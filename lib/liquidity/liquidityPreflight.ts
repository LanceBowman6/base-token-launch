import { isAddress, zeroAddress, type Address } from "viem";
import { getBaseMainnetClient } from "../baseMainnetClient";
import { prisma } from "../prisma";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress } from "../tokenValidation";
import { ERC20_TRADING_ABI, UNISWAP_V3_FACTORY_ABI, UNISWAP_V3_POOL_ABI } from "../trading/abis";
import {
  UNISWAP_V3_FACTORY_ADDRESS,
  UNISWAP_V3_POSITION_MANAGER_ADDRESS
} from "../trading/constants";
import { classifyRpcError, withRpcTimeout } from "../trading/rpc";
import { calculateLiquidityMintParams, calculateTickRange, getTickSpacing, MAX_TICK, MIN_TICK, parseDecimalUnits } from "./liquidityMath";
import { calculateInitialSqrtPriceX96, sortTokenAddresses } from "./priceMath";
import { buildPoolLifecycleConfig, PoolLifecycleError } from "./poolLifecycle";
import { readLiquidityAmounts } from "./liquidityPosition";

const EMPTY_CODE = "0x";
const PRICE_TOLERANCE_BPS = 100n;

export type LiquidityPreflightFinalStatus =
  | "POOL_NOT_CREATED"
  | "READY_TO_INITIALIZE"
  | "APPROVAL_REQUIRED"
  | "READY_FOR_MANUAL_LIQUIDITY"
  | "BLOCKED";

export type LiquidityPreflightCheckStatus = "PASS" | "BLOCKED" | "N/A";

export type LiquidityPreflightReport = {
  status: LiquidityPreflightFinalStatus;
  code: string | null;
  message: string;
  rpc: {
    status: LiquidityPreflightCheckStatus;
    chainId: number | null;
    latestBlock: string | null;
    latencyMs: number | null;
  };
  launchConfig: {
    status: LiquidityPreflightCheckStatus;
    id: string;
    tokenAddress: string | null;
    tokenSymbol: string | null;
    quoteTokenAddress: string | null;
    quoteTokenSymbol: string | null;
    feeTier: number | null;
    initialPrice: string | null;
    priceDirection: string | null;
    tokenLiquidity: string | null;
    quoteLiquidity: string | null;
  };
  contracts: {
    token: TokenReadState | null;
    quoteToken: TokenReadState | null;
    factoryCode: LiquidityPreflightCheckStatus;
    positionManagerCode: LiquidityPreflightCheckStatus;
  };
  pool: {
    status: "POOL_NOT_CREATED" | "POOL_EXISTS" | "POOL_NOT_INITIALIZED" | "POOL_INITIALIZED" | "BLOCKED";
    address: string | null;
    token0: string | null;
    token1: string | null;
    feeTier: number | null;
    tickSpacing: number | null;
    initialized: boolean;
    sqrtPriceX96: string | null;
    tick: number | null;
    liquidity: string | null;
  };
  priceCheck: {
    status: LiquidityPreflightCheckStatus;
    expectedSqrtPriceX96: string | null;
    currentSqrtPriceX96: string | null;
    message: string;
  };
  tickRange: {
    status: LiquidityPreflightCheckStatus;
    tickLower: number | null;
    tickUpper: number | null;
    tickSpacing: number | null;
    message: string;
  };
  amounts: {
    status: LiquidityPreflightCheckStatus;
    tokenAmountDesired: string | null;
    quoteAmountDesired: string | null;
    amount0Desired: string | null;
    amount1Desired: string | null;
    amount0Min: string | null;
    amount1Min: string | null;
  };
  balances: {
    token: BalanceCheck | null;
    quote: BalanceCheck | null;
  };
  approvals: {
    token: ApprovalCheck | null;
    quote: ApprovalCheck | null;
  };
};

export type TokenReadState = {
  address: string;
  code: LiquidityPreflightCheckStatus;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: string | null;
  balance: string | null;
};

export type BalanceCheck = {
  status: "SUFFICIENT" | "INSUFFICIENT";
  requiredAmount: string;
  currentBalance: string;
};

export type ApprovalCheck = {
  status: "SUFFICIENT" | "REQUIRED";
  requiredAmount: string;
  currentAllowance: string;
};

export class LiquidityPreflightError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "LIQUIDITY_PREFLIGHT_FAILED"
  ) {
    super(message);
    this.name = "LiquidityPreflightError";
  }
}

export function getLiquidityPreflightStatus(input: {
  poolAddress: string | null;
  poolInitialized: boolean;
  priceOk: boolean;
  tickRangeOk: boolean;
  tokenBalanceOk: boolean;
  quoteBalanceOk: boolean;
  tokenApprovalOk: boolean;
  quoteApprovalOk: boolean;
}) {
  if (!input.poolAddress) {
    return "POOL_NOT_CREATED" as const;
  }

  if (!input.poolInitialized) {
    return "READY_TO_INITIALIZE" as const;
  }

  if (!input.priceOk || !input.tickRangeOk || !input.tokenBalanceOk || !input.quoteBalanceOk) {
    return "BLOCKED" as const;
  }

  if (!input.tokenApprovalOk || !input.quoteApprovalOk) {
    return "APPROVAL_REQUIRED" as const;
  }

  return "READY_FOR_MANUAL_LIQUIDITY" as const;
}

export function isPriceWithinTolerance(current: bigint, expected: bigint, toleranceBps = PRICE_TOLERANCE_BPS) {
  if (current <= 0n || expected <= 0n) {
    return false;
  }

  const diff = current > expected ? current - expected : expected - current;
  return diff * 10000n <= expected * toleranceBps;
}

export function validatePreflightTickRange(tickLower: number, tickUpper: number, tickSpacing: number) {
  return (
    Number.isInteger(tickLower) &&
    Number.isInteger(tickUpper) &&
    Number.isInteger(tickSpacing) &&
    tickSpacing > 0 &&
    tickLower < tickUpper &&
    tickLower >= MIN_TICK &&
    tickUpper <= MAX_TICK &&
    tickLower % tickSpacing === 0 &&
    tickUpper % tickSpacing === 0
  );
}

export async function runLiquidityPreflight(launchConfigId: string, walletAddress: string): Promise<LiquidityPreflightReport> {
  if (!isAddress(walletAddress)) {
    throw new LiquidityPreflightError("walletAddress must be a valid address", 400, "INVALID_WALLET");
  }

  const wallet = normalizeAddress(walletAddress);
  const config = await prisma.tokenLaunchConfig.findUnique({
    where: { id: launchConfigId }
  });

  if (!config) {
    throw new LiquidityPreflightError("Token launch configuration was not found", 404, "INVALID_LAUNCH_CONFIG");
  }

  if (normalizeAddress(config.creatorAddress) !== wallet) {
    throw new LiquidityPreflightError("Wallet does not own this LaunchConfig.", 403, "UNAUTHORIZED");
  }

  let lifecycleConfig: ReturnType<typeof buildPoolLifecycleConfig>;
  let amounts: ReturnType<typeof readLiquidityAmounts>;
  try {
    lifecycleConfig = buildPoolLifecycleConfig(config);
    amounts = readLiquidityAmounts(config.liquidityConfig);
  } catch (error) {
    if (error instanceof PoolLifecycleError || error instanceof LiquidityPreflightError) {
      return missingConfigurationReport(config, error.code, error.message);
    }

    return missingConfigurationReport(config, "LIQUIDITY_CONFIG_REQUIRED", "Liquidity configuration is required");
  }
  const client = getBaseMainnetClient();
  const startedAt = Date.now();

  try {
    const [chainId, latestBlock] = await withRpcTimeout(Promise.all([client.getChainId(), client.getBlockNumber()]));
    const latencyMs = Date.now() - startedAt;

    if (chainId !== BASE_MAINNET_CHAIN_ID) {
      return blockedReport(config, lifecycleConfig, amounts, {
        code: "INVALID_NETWORK",
        message: "RPC chainId is not Base Mainnet.",
        rpc: { status: "BLOCKED", chainId, latestBlock: latestBlock.toString(), latencyMs }
      });
    }

    const [tokenCode, quoteCode, factoryCode, positionManagerCode] = await withRpcTimeout(
      Promise.all([
        client.getCode({ address: lifecycleConfig.tokenAddress as Address }),
        client.getCode({ address: lifecycleConfig.quoteTokenAddress as Address }),
        client.getCode({ address: UNISWAP_V3_FACTORY_ADDRESS }),
        client.getCode({ address: UNISWAP_V3_POSITION_MANAGER_ADDRESS })
      ])
    );

    if (isEmptyCode(tokenCode)) {
      return blockedReport(config, lifecycleConfig, amounts, {
        code: "TOKEN_CONTRACT_MISSING",
        message: "Token contract code is missing.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs }
      });
    }

    if (isEmptyCode(quoteCode)) {
      return blockedReport(config, lifecycleConfig, amounts, {
        code: "QUOTE_CONTRACT_MISSING",
        message: "Quote token contract code is missing.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs }
      });
    }

    if (isEmptyCode(factoryCode) || isEmptyCode(positionManagerCode)) {
      return blockedReport(config, lifecycleConfig, amounts, {
        code: "UNISWAP_CONTRACT_MISSING",
        message: "Uniswap V3 Factory or Position Manager code is missing.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs }
      });
    }

    const [token, quoteToken] = await Promise.all([
      readTokenState(lifecycleConfig.tokenAddress, wallet),
      readTokenState(lifecycleConfig.quoteTokenAddress, wallet)
    ]);

    if (token.decimals === null || quoteToken.decimals === null) {
      return blockedReport(config, lifecycleConfig, amounts, {
        code: "TOKEN_METADATA_UNAVAILABLE",
        message: "Token decimals could not be read.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs },
        token,
        quoteToken,
        factoryCode: "PASS",
        positionManagerCode: "PASS"
      });
    }

    const tokenAmount = parseDecimalUnits(amounts.tokenLiquidity, token.decimals, "tokenLiquidity");
    const quoteAmount = parseDecimalUnits(amounts.quoteLiquidity, quoteToken.decimals, "quoteLiquidity");
    const tokenBalance = BigInt(token.balance || "0");
    const quoteBalance = BigInt(quoteToken.balance || "0");
    const tokenBalanceCheck = buildBalanceCheck(tokenAmount, tokenBalance);
    const quoteBalanceCheck = buildBalanceCheck(quoteAmount, quoteBalance);
    const poolAddress = await withRpcTimeout(
      client.readContract({
        address: UNISWAP_V3_FACTORY_ADDRESS,
        abi: UNISWAP_V3_FACTORY_ABI,
        functionName: "getPool",
        args: [lifecycleConfig.tokenAddress as Address, lifecycleConfig.quoteTokenAddress as Address, lifecycleConfig.feeTier]
      })
    );
    const expectedPrice = calculateInitialSqrtPriceX96({
      tokenAddress: lifecycleConfig.tokenAddress,
      quoteTokenAddress: lifecycleConfig.quoteTokenAddress,
      tokenDecimals: token.decimals,
      quoteTokenDecimals: quoteToken.decimals,
      initialPrice: lifecycleConfig.initialPrice,
      priceDirection: lifecycleConfig.priceDirection
    });

    if (poolAddress === zeroAddress) {
      return {
        status: "POOL_NOT_CREATED",
        code: "POOL_NOT_CREATED",
        message: "Pool does not exist yet. V2-26 stops before any createPool transaction.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs },
        launchConfig: buildLaunchConfigSummary(config, lifecycleConfig, amounts),
        contracts: {
          token,
          quoteToken,
          factoryCode: "PASS",
          positionManagerCode: "PASS"
        },
        pool: emptyPool("POOL_NOT_CREATED"),
        priceCheck: {
          status: "N/A",
          expectedSqrtPriceX96: expectedPrice.sqrtPriceX96,
          currentSqrtPriceX96: null,
          message: "Pool must be created before comparing current price."
        },
        tickRange: {
          status: "N/A",
          tickLower: null,
          tickUpper: null,
          tickSpacing: getTickSpacing(lifecycleConfig.feeTier),
          message: "Pool must be initialized before using the current tick."
        },
        amounts: {
          status: "PASS",
          tokenAmountDesired: tokenAmount.toString(),
          quoteAmountDesired: quoteAmount.toString(),
          amount0Desired: null,
          amount1Desired: null,
          amount0Min: null,
          amount1Min: null
        },
        balances: {
          token: tokenBalanceCheck,
          quote: quoteBalanceCheck
        },
        approvals: {
          token: null,
          quote: null
        }
      };
    }

    const normalizedPoolAddress = normalizeAddress(poolAddress);
    const [poolToken0, poolToken1, poolFee, poolTickSpacing, poolLiquidity, slot0] = await withRpcTimeout(
      Promise.all([
        client.readContract({ address: normalizedPoolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "token0" }),
        client.readContract({ address: normalizedPoolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "token1" }),
        client.readContract({ address: normalizedPoolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "fee" }),
        client.readContract({ address: normalizedPoolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "tickSpacing" }),
        client.readContract({ address: normalizedPoolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "liquidity" }),
        client.readContract({ address: normalizedPoolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "slot0" })
      ])
    );
    const expectedTokens = sortTokenAddresses(lifecycleConfig.tokenAddress, lifecycleConfig.quoteTokenAddress);
    const normalizedToken0 = normalizeAddress(poolToken0);
    const normalizedToken1 = normalizeAddress(poolToken1);

    if (normalizedToken0 !== expectedTokens.token0 || normalizedToken1 !== expectedTokens.token1 || Number(poolFee) !== lifecycleConfig.feeTier) {
      return blockedReport(config, lifecycleConfig, amounts, {
        code: "POOL_CONFIGURATION_MISMATCH",
        message: "Pool token order or fee does not match LaunchConfig.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs },
        token,
        quoteToken,
        factoryCode: "PASS",
        positionManagerCode: "PASS",
        pool: {
          status: "BLOCKED",
          address: normalizedPoolAddress,
          token0: normalizedToken0,
          token1: normalizedToken1,
          feeTier: Number(poolFee),
          tickSpacing: Number(poolTickSpacing),
          initialized: false,
          sqrtPriceX96: null,
          tick: null,
          liquidity: poolLiquidity.toString()
        }
      });
    }

    const [sqrtPriceX96, currentTick] = slot0;
    const initialized = sqrtPriceX96 > 0n;
    const pool = {
      status: initialized ? "POOL_INITIALIZED" as const : "POOL_NOT_INITIALIZED" as const,
      address: normalizedPoolAddress,
      token0: normalizedToken0,
      token1: normalizedToken1,
      feeTier: Number(poolFee),
      tickSpacing: Number(poolTickSpacing),
      initialized,
      sqrtPriceX96: sqrtPriceX96.toString(),
      tick: Number(currentTick),
      liquidity: poolLiquidity.toString()
    };

    if (!initialized) {
      return {
        status: "READY_TO_INITIALIZE",
        code: "POOL_NOT_INITIALIZED",
        message: "Pool exists but is not initialized. V2-26 stops before initialize.",
        rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs },
        launchConfig: buildLaunchConfigSummary(config, lifecycleConfig, amounts),
        contracts: { token, quoteToken, factoryCode: "PASS", positionManagerCode: "PASS" },
        pool,
        priceCheck: {
          status: "N/A",
          expectedSqrtPriceX96: expectedPrice.sqrtPriceX96,
          currentSqrtPriceX96: sqrtPriceX96.toString(),
          message: "Pool is not initialized yet."
        },
        tickRange: {
          status: "N/A",
          tickLower: null,
          tickUpper: null,
          tickSpacing: Number(poolTickSpacing),
          message: "Pool must be initialized before using the current tick."
        },
        amounts: {
          status: "PASS",
          tokenAmountDesired: tokenAmount.toString(),
          quoteAmountDesired: quoteAmount.toString(),
          amount0Desired: null,
          amount1Desired: null,
          amount0Min: null,
          amount1Min: null
        },
        balances: { token: tokenBalanceCheck, quote: quoteBalanceCheck },
        approvals: { token: null, quote: null }
      };
    }

    const priceOk = isPriceWithinTolerance(sqrtPriceX96, BigInt(expectedPrice.sqrtPriceX96));
    const range = calculateTickRange(Number(currentTick), lifecycleConfig.feeTier);
    const tickRangeOk = validatePreflightTickRange(range.tickLower, range.tickUpper, Number(poolTickSpacing));
    const mintParams = calculateLiquidityMintParams({
      tokenAddress: lifecycleConfig.tokenAddress,
      quoteTokenAddress: lifecycleConfig.quoteTokenAddress,
      tokenDecimals: token.decimals,
      quoteTokenDecimals: quoteToken.decimals,
      feeTier: lifecycleConfig.feeTier,
      currentTick: Number(currentTick),
      tokenLiquidity: amounts.tokenLiquidity,
      quoteLiquidity: amounts.quoteLiquidity,
      recipient: wallet,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 300)
    });
    const [tokenAllowance, quoteAllowance] = await withRpcTimeout(
      Promise.all([
        client.readContract({
          address: lifecycleConfig.tokenAddress as Address,
          abi: ERC20_TRADING_ABI,
          functionName: "allowance",
          args: [wallet as Address, UNISWAP_V3_POSITION_MANAGER_ADDRESS]
        }),
        client.readContract({
          address: lifecycleConfig.quoteTokenAddress as Address,
          abi: ERC20_TRADING_ABI,
          functionName: "allowance",
          args: [wallet as Address, UNISWAP_V3_POSITION_MANAGER_ADDRESS]
        })
      ])
    );
    const tokenApproval = buildApprovalCheck(BigInt(mintParams.tokenAmountDesired), tokenAllowance);
    const quoteApproval = buildApprovalCheck(BigInt(mintParams.quoteAmountDesired), quoteAllowance);
    const finalStatus = getLiquidityPreflightStatus({
      poolAddress: normalizedPoolAddress,
      poolInitialized: true,
      priceOk,
      tickRangeOk,
      tokenBalanceOk: tokenBalanceCheck.status === "SUFFICIENT",
      quoteBalanceOk: quoteBalanceCheck.status === "SUFFICIENT",
      tokenApprovalOk: tokenApproval.status === "SUFFICIENT",
      quoteApprovalOk: quoteApproval.status === "SUFFICIENT"
    });

    return {
      status: finalStatus,
      code: finalStatus === "BLOCKED" ? "LIQUIDITY_PREFLIGHT_BLOCKED" : null,
      message: finalStatusMessage(finalStatus),
      rpc: { status: "PASS", chainId, latestBlock: latestBlock.toString(), latencyMs },
      launchConfig: buildLaunchConfigSummary(config, lifecycleConfig, amounts),
      contracts: { token, quoteToken, factoryCode: "PASS", positionManagerCode: "PASS" },
      pool,
      priceCheck: {
        status: priceOk ? "PASS" : "BLOCKED",
        expectedSqrtPriceX96: expectedPrice.sqrtPriceX96,
        currentSqrtPriceX96: sqrtPriceX96.toString(),
        message: priceOk ? "Pool price is within tolerance." : "PRICE_MISMATCH"
      },
      tickRange: {
        status: tickRangeOk ? "PASS" : "BLOCKED",
        tickLower: range.tickLower,
        tickUpper: range.tickUpper,
        tickSpacing: Number(poolTickSpacing),
        message: tickRangeOk ? "Tick range is valid." : "INVALID_TICK_RANGE"
      },
      amounts: {
        status: "PASS",
        tokenAmountDesired: mintParams.tokenAmountDesired,
        quoteAmountDesired: mintParams.quoteAmountDesired,
        amount0Desired: mintParams.amount0Desired,
        amount1Desired: mintParams.amount1Desired,
        amount0Min: mintParams.amount0Min,
        amount1Min: mintParams.amount1Min
      },
      balances: { token: tokenBalanceCheck, quote: quoteBalanceCheck },
      approvals: { token: tokenApproval, quote: quoteApproval }
    };
  } catch (error) {
    if (error instanceof PoolLifecycleError || error instanceof LiquidityPreflightError) {
      throw error;
    }

    const classified = classifyRpcError(error);
    return blockedReport(config, lifecycleConfig, amounts, {
      code: classified.code,
      message: classified.message,
      rpc: { status: "BLOCKED", chainId: null, latestBlock: null, latencyMs: Date.now() - startedAt }
    });
  }
}

export async function readLiquidityPreflightDatabaseCounts() {
  const [Token, MarketToken, Pool, Trade, TokenLaunchConfig, LiquidityPosition] = await Promise.all([
    prisma.token.count(),
    prisma.marketToken.count(),
    prisma.pool.count(),
    prisma.trade.count(),
    prisma.tokenLaunchConfig.count(),
    prisma.liquidityPosition.count()
  ]);

  return { Token, MarketToken, Pool, Trade, TokenLaunchConfig, LiquidityPosition };
}

async function readTokenState(address: string, wallet: string): Promise<TokenReadState> {
  const client = getBaseMainnetClient();
  const [code, name, symbol, decimals, totalSupply, balance] = await withRpcTimeout(
    Promise.all([
      client.getCode({ address: address as Address }),
      client.readContract({ address: address as Address, abi: ERC20_TRADING_ABI, functionName: "name" }),
      client.readContract({ address: address as Address, abi: ERC20_TRADING_ABI, functionName: "symbol" }),
      client.readContract({ address: address as Address, abi: ERC20_TRADING_ABI, functionName: "decimals" }),
      client.readContract({ address: address as Address, abi: ERC20_TRADING_ABI, functionName: "totalSupply" }),
      client.readContract({
        address: address as Address,
        abi: ERC20_TRADING_ABI,
        functionName: "balanceOf",
        args: [wallet as Address]
      })
    ])
  );

  return {
    address: normalizeAddress(address),
    code: isEmptyCode(code) ? "BLOCKED" : "PASS",
    name: String(name),
    symbol: String(symbol),
    decimals: Number(decimals),
    totalSupply: totalSupply.toString(),
    balance: balance.toString()
  };
}

function buildBalanceCheck(required: bigint, current: bigint): BalanceCheck {
  return {
    status: current >= required ? "SUFFICIENT" : "INSUFFICIENT",
    requiredAmount: required.toString(),
    currentBalance: current.toString()
  };
}

function buildApprovalCheck(required: bigint, current: bigint): ApprovalCheck {
  return {
    status: current >= required ? "SUFFICIENT" : "REQUIRED",
    requiredAmount: required.toString(),
    currentAllowance: current.toString()
  };
}

function isEmptyCode(code: string | undefined) {
  return !code || code === EMPTY_CODE;
}

function buildLaunchConfigSummary(
  config: { id: string; tokenAddress: string | null; symbol: string },
  lifecycleConfig: ReturnType<typeof buildPoolLifecycleConfig>,
  amounts: ReturnType<typeof readLiquidityAmounts>
): LiquidityPreflightReport["launchConfig"] {
  return {
    status: "PASS",
    id: config.id,
    tokenAddress: config.tokenAddress ? normalizeAddress(config.tokenAddress) : null,
    tokenSymbol: config.symbol,
    quoteTokenAddress: lifecycleConfig.quoteTokenAddress,
    quoteTokenSymbol: lifecycleConfig.quoteTokenSymbol,
    feeTier: lifecycleConfig.feeTier,
    initialPrice: lifecycleConfig.initialPrice,
    priceDirection: lifecycleConfig.priceDirection,
    tokenLiquidity: amounts.tokenLiquidity,
    quoteLiquidity: amounts.quoteLiquidity
  };
}

function emptyPool(status: LiquidityPreflightReport["pool"]["status"]): LiquidityPreflightReport["pool"] {
  return {
    status,
    address: null,
    token0: null,
    token1: null,
    feeTier: null,
    tickSpacing: null,
    initialized: false,
    sqrtPriceX96: null,
    tick: null,
    liquidity: null
  };
}

function blockedReport(
  config: { id: string; tokenAddress: string | null; symbol: string },
  lifecycleConfig: ReturnType<typeof buildPoolLifecycleConfig>,
  amounts: ReturnType<typeof readLiquidityAmounts>,
  partial: {
    code: string;
    message: string;
    rpc: LiquidityPreflightReport["rpc"];
    token?: TokenReadState | null;
    quoteToken?: TokenReadState | null;
    factoryCode?: LiquidityPreflightCheckStatus;
    positionManagerCode?: LiquidityPreflightCheckStatus;
    pool?: LiquidityPreflightReport["pool"];
  }
): LiquidityPreflightReport {
  return {
    status: "BLOCKED",
    code: partial.code,
    message: partial.message,
    rpc: partial.rpc,
    launchConfig: buildLaunchConfigSummary(config, lifecycleConfig, amounts),
    contracts: {
      token: partial.token ?? null,
      quoteToken: partial.quoteToken ?? null,
      factoryCode: partial.factoryCode ?? "N/A",
      positionManagerCode: partial.positionManagerCode ?? "N/A"
    },
    pool: partial.pool ?? emptyPool("BLOCKED"),
    priceCheck: {
      status: "N/A",
      expectedSqrtPriceX96: null,
      currentSqrtPriceX96: null,
      message: partial.message
    },
    tickRange: {
      status: "N/A",
      tickLower: null,
      tickUpper: null,
      tickSpacing: null,
      message: partial.message
    },
    amounts: {
      status: "N/A",
      tokenAmountDesired: null,
      quoteAmountDesired: null,
      amount0Desired: null,
      amount1Desired: null,
      amount0Min: null,
      amount1Min: null
    },
    balances: {
      token: null,
      quote: null
    },
    approvals: {
      token: null,
      quote: null
    }
  };
}

function missingConfigurationReport(
  config: { id: string; tokenAddress: string | null; symbol: string },
  code: string,
  message: string
): LiquidityPreflightReport {
  return {
    status: "BLOCKED",
    code,
    message,
    rpc: {
      status: "N/A",
      chainId: null,
      latestBlock: null,
      latencyMs: null
    },
    launchConfig: {
      status: "BLOCKED",
      id: config.id,
      tokenAddress: config.tokenAddress ? normalizeAddress(config.tokenAddress) : null,
      tokenSymbol: config.symbol || null,
      quoteTokenAddress: null,
      quoteTokenSymbol: null,
      feeTier: null,
      initialPrice: null,
      priceDirection: null,
      tokenLiquidity: null,
      quoteLiquidity: null
    },
    contracts: {
      token: null,
      quoteToken: null,
      factoryCode: "N/A",
      positionManagerCode: "N/A"
    },
    pool: emptyPool("BLOCKED"),
    priceCheck: {
      status: "N/A",
      expectedSqrtPriceX96: null,
      currentSqrtPriceX96: null,
      message
    },
    tickRange: {
      status: "N/A",
      tickLower: null,
      tickUpper: null,
      tickSpacing: null,
      message
    },
    amounts: {
      status: "N/A",
      tokenAmountDesired: null,
      quoteAmountDesired: null,
      amount0Desired: null,
      amount1Desired: null,
      amount0Min: null,
      amount1Min: null
    },
    balances: {
      token: null,
      quote: null
    },
    approvals: {
      token: null,
      quote: null
    }
  };
}

function finalStatusMessage(status: LiquidityPreflightFinalStatus) {
  if (status === "READY_FOR_MANUAL_LIQUIDITY") {
    return "Preflight passed. User may manually proceed to approval/mint in a later step.";
  }

  if (status === "APPROVAL_REQUIRED") {
    return "Pool and balances are ready. Manual approval is required before mint.";
  }

  if (status === "READY_TO_INITIALIZE") {
    return "Pool exists but needs manual initialization.";
  }

  if (status === "POOL_NOT_CREATED") {
    return "Pool does not exist.";
  }

  return "Preflight blocked.";
}
