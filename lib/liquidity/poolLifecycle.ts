import { Prisma } from "@prisma/client";
import {
  decodeEventLog,
  decodeFunctionData,
  isAddress,
  isHash,
  zeroAddress,
  type Address,
  type Hash
} from "viem";
import { getBaseMainnetClient } from "../baseMainnetClient";
import { prisma } from "../prisma";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress } from "../tokenValidation";
import { ERC20_TRADING_ABI, UNISWAP_V3_FACTORY_ABI, UNISWAP_V3_POOL_ABI } from "../trading/abis";
import { UNISWAP_V3_FACTORY_ADDRESS, UNISWAP_V3_FEE_TIERS } from "../trading/constants";
import { classifyRpcError, withRpcTimeout } from "../trading/rpc";
import { MARKET_DATA_SOURCE } from "../market-data/types";
import { calculateInitialSqrtPriceX96, sortTokenAddresses, type PriceDirection } from "./priceMath";

export type PoolLifecycleStatus =
  | "POOL_NOT_CREATED"
  | "POOL_EXISTS"
  | "POOL_CREATED"
  | "POOL_NOT_INITIALIZED"
  | "INITIALIZED"
  | "RPC_UNAVAILABLE";

export class PoolLifecycleError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "POOL_LIFECYCLE_FAILED"
  ) {
    super(message);
    this.name = "PoolLifecycleError";
  }
}

export type PoolLifecycleConfig = {
  launchConfigId: string;
  creatorAddress: string;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  feeTier: number;
  initialPrice: string;
  priceDirection: PriceDirection;
};

export type VerifiedPoolState = {
  status: PoolLifecycleStatus;
  chainId: number;
  factoryAddress: string;
  poolAddress: string | null;
  token0Address: string | null;
  token1Address: string | null;
  token0Symbol: string | null;
  token1Symbol: string | null;
  feeTier: number;
  initialized: boolean;
  sqrtPriceX96: string | null;
  tick: number | null;
  liquidity: string | null;
};

export function assertSupportedFeeTier(feeTier: number) {
  if (!UNISWAP_V3_FEE_TIERS.includes(feeTier as 100 | 500 | 3000 | 10000)) {
    throw new PoolLifecycleError("feeTier must be 100, 500, 3000, or 10000", 400, "INVALID_FEE_TIER");
  }
}

export function buildPoolLifecycleConfig(config: {
  id: string;
  creatorAddress: string;
  tokenAddress: string | null;
  symbol: string;
  decimals: number;
  chainId: number;
  liquidityEnabled: boolean;
  liquidityConfig: Prisma.JsonValue | null;
}): PoolLifecycleConfig {
  if (config.chainId !== BASE_MAINNET_CHAIN_ID) {
    throw new PoolLifecycleError("chainId must be 8453", 400, "INVALID_NETWORK");
  }

  if (!config.tokenAddress || !isAddress(config.tokenAddress)) {
    throw new PoolLifecycleError("LaunchConfig tokenAddress is required", 400, "TOKEN_NOT_CREATED");
  }

  if (!config.liquidityEnabled || !config.liquidityConfig || typeof config.liquidityConfig !== "object" || Array.isArray(config.liquidityConfig)) {
    throw new PoolLifecycleError("Liquidity configuration is required", 400, "LIQUIDITY_CONFIG_REQUIRED");
  }

  const liquidityConfig = config.liquidityConfig as Record<string, unknown>;
  const quoteTokenAddress = typeof liquidityConfig.quoteToken === "string" ? normalizeAddress(liquidityConfig.quoteToken) : "";
  const feeTier = Number(liquidityConfig.feeTier);
  const initialPrice = typeof liquidityConfig.initialPrice === "string" ? liquidityConfig.initialPrice : "";
  const priceDirection = typeof liquidityConfig.priceDirection === "string" ? liquidityConfig.priceDirection : "";

  if (!isAddress(quoteTokenAddress)) {
    throw new PoolLifecycleError("quoteToken must be a valid address", 400, "INVALID_QUOTE_TOKEN");
  }

  if (normalizeAddress(config.tokenAddress) === quoteTokenAddress) {
    throw new PoolLifecycleError("quote token cannot equal token", 400, "INVALID_QUOTE_TOKEN");
  }

  assertSupportedFeeTier(feeTier);

  if (priceDirection !== "QUOTE_PER_TOKEN" && priceDirection !== "TOKEN_PER_QUOTE") {
    throw new PoolLifecycleError("priceDirection must be QUOTE_PER_TOKEN or TOKEN_PER_QUOTE", 400, "INVALID_INITIAL_PRICE");
  }

  return {
    launchConfigId: config.id,
    creatorAddress: normalizeAddress(config.creatorAddress),
    tokenAddress: normalizeAddress(config.tokenAddress),
    tokenSymbol: config.symbol,
    tokenDecimals: config.decimals,
    quoteTokenAddress,
    quoteTokenSymbol: quoteTokenAddress === "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" ? "USDC" : "WETH",
    quoteTokenDecimals: quoteTokenAddress === "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" ? 6 : 18,
    feeTier,
    initialPrice,
    priceDirection
  };
}

export async function readPoolLifecycleState(input: PoolLifecycleConfig): Promise<VerifiedPoolState> {
  const client = getBaseMainnetClient();
  assertSupportedFeeTier(input.feeTier);
  const expected = sortTokenAddresses(input.tokenAddress, input.quoteTokenAddress);

  try {
    const chainId = await withRpcTimeout(client.getChainId());
    if (chainId !== BASE_MAINNET_CHAIN_ID) {
      throw new PoolLifecycleError("Invalid network. Expected Base Mainnet.", 400, "INVALID_NETWORK");
    }

    const poolAddress = await withRpcTimeout(
      client.readContract({
        address: UNISWAP_V3_FACTORY_ADDRESS,
        abi: UNISWAP_V3_FACTORY_ABI,
        functionName: "getPool",
        args: [input.tokenAddress as Address, input.quoteTokenAddress as Address, input.feeTier]
      })
    );

    if (poolAddress === zeroAddress) {
      return {
        status: "POOL_NOT_CREATED",
        chainId,
        factoryAddress: normalizeAddress(UNISWAP_V3_FACTORY_ADDRESS),
        poolAddress: null,
        token0Address: null,
        token1Address: null,
        token0Symbol: null,
        token1Symbol: null,
        feeTier: input.feeTier,
        initialized: false,
        sqrtPriceX96: null,
        tick: null,
        liquidity: null
      };
    }

    return readExistingPoolState(normalizeAddress(poolAddress), input, expected, chainId);
  } catch (error) {
    if (error instanceof PoolLifecycleError) {
      throw error;
    }

    const classified = classifyRpcError(error);
    throw new PoolLifecycleError(classified.message, classified.status, classified.code);
  }
}

export async function verifyCreatePoolTransaction({
  transactionHash,
  walletAddress,
  config
}: {
  transactionHash: string;
  walletAddress: string;
  config: PoolLifecycleConfig;
}) {
  if (!isHash(transactionHash)) {
    throw new PoolLifecycleError("transactionHash must be valid", 400, "INVALID_TRANSACTION_HASH");
  }

  const client = getBaseMainnetClient();
  const expectedWallet = normalizeAddress(walletAddress);
  const expected = sortTokenAddresses(config.tokenAddress, config.quoteTokenAddress);

  try {
    const [chainId, transaction, receipt] = await Promise.all([
      client.getChainId(),
      client.getTransaction({ hash: transactionHash as Hash }).catch(() => null),
      client.getTransactionReceipt({ hash: transactionHash as Hash }).catch(() => null)
    ]);

    if (chainId !== BASE_MAINNET_CHAIN_ID) {
      throw new PoolLifecycleError("Invalid network. Expected Base Mainnet.", 400, "INVALID_NETWORK");
    }

    if (!transaction || !receipt) {
      throw new PoolLifecycleError("Pool creation transaction was not found.", 404, "TRANSACTION_NOT_FOUND");
    }

    if (normalizeAddress(transaction.from) !== expectedWallet) {
      throw new PoolLifecycleError("Wallet does not match transaction sender.", 403, "UNAUTHORIZED");
    }

    if (!transaction.to || normalizeAddress(transaction.to) !== normalizeAddress(UNISWAP_V3_FACTORY_ADDRESS)) {
      throw new PoolLifecycleError("Transaction did not call Uniswap V3 Factory.", 400, "INVALID_FACTORY");
    }

    if (receipt.status !== "success") {
      throw new PoolLifecycleError("Pool creation transaction reverted.", 400, "TRANSACTION_REVERTED");
    }

    const decoded = decodeFunctionData({
      abi: UNISWAP_V3_FACTORY_ABI,
      data: transaction.input
    });
    if (decoded.functionName !== "createPool") {
      throw new PoolLifecycleError("Transaction calldata is not createPool.", 400, "INVALID_CALLDATA");
    }

    const [tokenA, tokenB, fee] = decoded.args;
    const decodedTokens = sortTokenAddresses(tokenA, tokenB);
    if (decodedTokens.token0 !== expected.token0 || decodedTokens.token1 !== expected.token1 || Number(fee) !== config.feeTier) {
      throw new PoolLifecycleError("createPool calldata does not match LaunchConfig.", 400, "INVALID_CALLDATA");
    }

    const event = receipt.logs
      .filter((log) => normalizeAddress(log.address) === normalizeAddress(UNISWAP_V3_FACTORY_ADDRESS))
      .map((log) => {
        try {
          return decodeEventLog({
            abi: UNISWAP_V3_FACTORY_ABI,
            data: log.data,
            topics: log.topics
          });
        } catch {
          return null;
        }
      })
      .find((log) => log?.eventName === "PoolCreated");

    if (!event || event.eventName !== "PoolCreated") {
      throw new PoolLifecycleError("PoolCreated event was not found.", 400, "POOL_CREATED_EVENT_NOT_FOUND");
    }

    const eventToken0 = normalizeAddress(event.args.token0);
    const eventToken1 = normalizeAddress(event.args.token1);
    const eventPool = normalizeAddress(event.args.pool);
    if (eventToken0 !== expected.token0 || eventToken1 !== expected.token1 || Number(event.args.fee) !== config.feeTier) {
      throw new PoolLifecycleError("PoolCreated event does not match LaunchConfig.", 400, "POOL_EVENT_MISMATCH");
    }

    const state = await readExistingPoolState(eventPool, config, expected, chainId);
    await upsertVerifiedPool(state);
    await updateLaunchConfigPoolState(config.launchConfigId, state, {
      poolCreateTransactionHash: transactionHash.toLowerCase(),
      poolStatus: state.initialized ? "INITIALIZED" : "POOL_CREATED"
    });
    return state;
  } catch (error) {
    if (error instanceof PoolLifecycleError) {
      throw error;
    }

    const classified = classifyRpcError(error);
    throw new PoolLifecycleError(classified.message, classified.status, classified.code);
  }
}

export async function verifyInitializePoolTransaction({
  transactionHash,
  walletAddress,
  config
}: {
  transactionHash: string;
  walletAddress: string;
  config: PoolLifecycleConfig;
}) {
  if (!isHash(transactionHash)) {
    throw new PoolLifecycleError("transactionHash must be valid", 400, "INVALID_TRANSACTION_HASH");
  }

  const before = await readPoolLifecycleState(config);
  if (!before.poolAddress) {
    throw new PoolLifecycleError("Pool must exist before initialization.", 400, "POOL_NOT_CREATED");
  }

  const expectedSqrt = calculateInitialSqrtPriceX96({
    tokenAddress: config.tokenAddress,
    quoteTokenAddress: config.quoteTokenAddress,
    tokenDecimals: config.tokenDecimals,
    quoteTokenDecimals: config.quoteTokenDecimals,
    initialPrice: config.initialPrice,
    priceDirection: config.priceDirection
  }).sqrtPriceX96;
  const client = getBaseMainnetClient();
  const expectedWallet = normalizeAddress(walletAddress);

  try {
    const [chainId, transaction, receipt] = await Promise.all([
      client.getChainId(),
      client.getTransaction({ hash: transactionHash as Hash }).catch(() => null),
      client.getTransactionReceipt({ hash: transactionHash as Hash }).catch(() => null)
    ]);

    if (chainId !== BASE_MAINNET_CHAIN_ID) {
      throw new PoolLifecycleError("Invalid network. Expected Base Mainnet.", 400, "INVALID_NETWORK");
    }

    if (!transaction || !receipt) {
      throw new PoolLifecycleError("Pool initialization transaction was not found.", 404, "TRANSACTION_NOT_FOUND");
    }

    if (normalizeAddress(transaction.from) !== expectedWallet) {
      throw new PoolLifecycleError("Wallet does not match transaction sender.", 403, "UNAUTHORIZED");
    }

    if (!transaction.to || normalizeAddress(transaction.to) !== before.poolAddress) {
      throw new PoolLifecycleError("Transaction did not call the expected pool.", 400, "INVALID_POOL");
    }

    if (receipt.status !== "success") {
      throw new PoolLifecycleError("Pool initialization transaction reverted.", 400, "TRANSACTION_REVERTED");
    }

    const decoded = decodeFunctionData({
      abi: UNISWAP_V3_POOL_ABI,
      data: transaction.input
    });
    if (decoded.functionName !== "initialize" || decoded.args[0].toString() !== expectedSqrt) {
      throw new PoolLifecycleError("initialize calldata does not match LaunchConfig price.", 400, "INVALID_CALLDATA");
    }

    const state = await readPoolLifecycleState(config);
    if (!state.initialized || state.sqrtPriceX96 === "0") {
      throw new PoolLifecycleError("Pool is not initialized after transaction.", 400, "POOL_NOT_INITIALIZED");
    }

    await upsertVerifiedPool(state);
    await updateLaunchConfigPoolState(config.launchConfigId, state, {
      poolInitializeTransactionHash: transactionHash.toLowerCase(),
      poolStatus: "INITIALIZED"
    });
    return state;
  } catch (error) {
    if (error instanceof PoolLifecycleError) {
      throw error;
    }

    const classified = classifyRpcError(error);
    throw new PoolLifecycleError(classified.message, classified.status, classified.code);
  }
}

export async function syncExistingPool(config: PoolLifecycleConfig) {
  const state = await readPoolLifecycleState(config);
  if (state.poolAddress) {
    await upsertVerifiedPool(state);
  }

  await updateLaunchConfigPoolState(config.launchConfigId, state, {
    poolStatus: state.initialized ? "INITIALIZED" : state.poolAddress ? "POOL_CREATED" : "POOL_NOT_CREATED"
  });

  return state;
}

async function readExistingPoolState(
  poolAddress: string,
  input: PoolLifecycleConfig,
  expected: { token0: string; token1: string },
  chainId: number
): Promise<VerifiedPoolState> {
  const client = getBaseMainnetClient();
  const [token0, token1, fee, liquidity, slot0, token0Symbol, token1Symbol] = await withRpcTimeout(
    Promise.all([
      client.readContract({ address: poolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "token0" }),
      client.readContract({ address: poolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "token1" }),
      client.readContract({ address: poolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "fee" }),
      client.readContract({ address: poolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "liquidity" }),
      client.readContract({ address: poolAddress as Address, abi: UNISWAP_V3_POOL_ABI, functionName: "slot0" }),
      client.readContract({ address: expected.token0 as Address, abi: ERC20_TRADING_ABI, functionName: "symbol" }),
      client.readContract({ address: expected.token1 as Address, abi: ERC20_TRADING_ABI, functionName: "symbol" })
    ])
  );
  const normalizedToken0 = normalizeAddress(token0);
  const normalizedToken1 = normalizeAddress(token1);
  const [sqrtPriceX96, tick] = slot0;
  const initialized = sqrtPriceX96 > 0n;

  if (normalizedToken0 !== expected.token0 || normalizedToken1 !== expected.token1 || Number(fee) !== input.feeTier) {
    throw new PoolLifecycleError("Pool token order or fee does not match LaunchConfig.", 400, "INVALID_POOL");
  }

  return {
    status: initialized ? "INITIALIZED" : "POOL_NOT_INITIALIZED",
    chainId,
    factoryAddress: normalizeAddress(UNISWAP_V3_FACTORY_ADDRESS),
    poolAddress,
    token0Address: normalizedToken0,
    token1Address: normalizedToken1,
    token0Symbol: String(token0Symbol),
    token1Symbol: String(token1Symbol),
    feeTier: input.feeTier,
    initialized,
    sqrtPriceX96: sqrtPriceX96.toString(),
    tick: Number(tick),
    liquidity: liquidity.toString()
  };
}

export async function upsertVerifiedPool(state: VerifiedPoolState) {
  if (!state.poolAddress || !state.token0Address || !state.token1Address) {
    return null;
  }

  return prisma.pool.upsert({
    where: {
      chainId_address: {
        chainId: state.chainId,
        address: state.poolAddress
      }
    },
    create: poolStateToPrisma(state),
    update: poolStateToPrisma(state)
  });
}

async function updateLaunchConfigPoolState(
  launchConfigId: string,
  state: VerifiedPoolState,
  metadata: Record<string, string | null>
) {
  const existing = await prisma.tokenLaunchConfig.findUnique({
    where: { id: launchConfigId },
    select: { liquidityConfig: true }
  });
  const current =
    existing?.liquidityConfig && typeof existing.liquidityConfig === "object" && !Array.isArray(existing.liquidityConfig)
      ? (existing.liquidityConfig as Record<string, unknown>)
      : {};

  return prisma.tokenLaunchConfig.update({
    where: { id: launchConfigId },
    data: {
      liquidityConfig: {
        ...current,
        poolStatus: metadata.poolStatus,
        poolAddress: state.poolAddress,
        poolToken0: state.token0Address,
        poolToken1: state.token1Address,
        poolInitialized: state.initialized,
        poolSqrtPriceX96: state.sqrtPriceX96,
        poolTick: state.tick,
        poolLiquidity: state.liquidity,
        poolCreateTransactionHash: metadata.poolCreateTransactionHash ?? current.poolCreateTransactionHash ?? null,
        poolInitializeTransactionHash: metadata.poolInitializeTransactionHash ?? current.poolInitializeTransactionHash ?? null,
        poolUpdatedAt: new Date().toISOString()
      } as Prisma.InputJsonValue
    }
  });
}

function poolStateToPrisma(state: VerifiedPoolState): Prisma.PoolUncheckedCreateInput {
  return {
    chainId: state.chainId,
    address: state.poolAddress || "",
    dex: "Uniswap V3",
    version: "v3",
    token0Address: state.token0Address || "",
    token1Address: state.token1Address || "",
    token0Symbol: state.token0Symbol,
    token1Symbol: state.token1Symbol,
    feeTier: state.feeTier,
    priceUsd: null,
    liquidityUsd: null,
    volume24hUsd: null,
    source: MARKET_DATA_SOURCE,
    lastSyncedAt: new Date()
  };
}
