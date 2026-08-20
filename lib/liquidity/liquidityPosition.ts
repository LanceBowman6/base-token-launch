import { Prisma } from "@prisma/client";
import { decodeEventLog, decodeFunctionData, isHash, zeroAddress, type Address, type Hash, type Hex, type Log } from "viem";
import { getBaseMainnetClient } from "../baseMainnetClient";
import { prisma } from "../prisma";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress } from "../tokenValidation";
import { ERC20_TRADING_ABI, UNISWAP_V3_POSITION_MANAGER_ABI } from "../trading/abis";
import { UNISWAP_V3_POSITION_MANAGER_ADDRESS } from "../trading/constants";
import { classifyRpcError } from "../trading/rpc";
import { calculateLiquidityMintParams, type LiquidityMintParams } from "./liquidityMath";
import { buildPoolLifecycleConfig, readPoolLifecycleState, type PoolLifecycleConfig } from "./poolLifecycle";

export class LiquidityPositionError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "LIQUIDITY_POSITION_FAILED"
  ) {
    super(message);
    this.name = "LiquidityPositionError";
  }
}

export type LiquidityPreparation = {
  poolStatus: "POOL_NOT_CREATED" | "POOL_NOT_INITIALIZED" | "READY";
  poolAddress: string | null;
  mintParams: LiquidityMintParams | null;
  tokenAllowance: {
    requiredAmount: string;
    currentAllowance: string | null;
    sufficient: boolean | null;
  };
  quoteAllowance: {
    requiredAmount: string;
    currentAllowance: string | null;
    sufficient: boolean | null;
  };
};

export type LiquidityPositionLifecycleStatus =
  | "NOT_CREATED"
  | "APPROVAL_REQUIRED"
  | "APPROVING"
  | "APPROVAL_CONFIRMING"
  | "APPROVED"
  | "MINT_READY"
  | "MINTING"
  | "MINT_CONFIRMING"
  | "ACTIVE"
  | "FAILED"
  | "RECOVERY_REQUIRED";

export type VerifiedLiquidityPosition = {
  launchConfigId: string;
  positionTokenId: string;
  positionOwner: string;
  poolAddress: string;
  chainId: number;
  token0Address: string;
  token1Address: string;
  feeTier: number;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  amount0: string;
  amount1: string;
  transactionHash: string;
  blockNumber: string;
};

export async function prepareLiquidityMint(config: {
  id: string;
  creatorAddress: string;
  tokenAddress: string | null;
  symbol: string;
  decimals: number;
  chainId: number;
  liquidityEnabled: boolean;
  liquidityConfig: Prisma.JsonValue | null;
}, walletAddress: string): Promise<LiquidityPreparation> {
  const lifecycleConfig = buildPoolLifecycleConfig(config);
  const pool = await readPoolLifecycleState(lifecycleConfig);

  if (!pool.poolAddress) {
    return blockedPreparation("POOL_NOT_CREATED", null);
  }

  if (!pool.initialized || pool.tick === null) {
    return blockedPreparation("POOL_NOT_INITIALIZED", pool.poolAddress);
  }

  const amounts = readLiquidityAmounts(config.liquidityConfig);
  const mintParams = calculateLiquidityMintParams({
    tokenAddress: lifecycleConfig.tokenAddress,
    quoteTokenAddress: lifecycleConfig.quoteTokenAddress,
    tokenDecimals: lifecycleConfig.tokenDecimals,
    quoteTokenDecimals: lifecycleConfig.quoteTokenDecimals,
    feeTier: lifecycleConfig.feeTier,
    currentTick: pool.tick,
    tokenLiquidity: amounts.tokenLiquidity,
    quoteLiquidity: amounts.quoteLiquidity,
    recipient: walletAddress,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 300)
  });
  const client = getBaseMainnetClient();

  try {
    const [tokenAllowance, quoteAllowance] = await Promise.all([
      client.readContract({
        address: lifecycleConfig.tokenAddress as Address,
        abi: ERC20_TRADING_ABI,
        functionName: "allowance",
        args: [walletAddress as Address, UNISWAP_V3_POSITION_MANAGER_ADDRESS]
      }).catch(() => null),
      client.readContract({
        address: lifecycleConfig.quoteTokenAddress as Address,
        abi: ERC20_TRADING_ABI,
        functionName: "allowance",
        args: [walletAddress as Address, UNISWAP_V3_POSITION_MANAGER_ADDRESS]
      }).catch(() => null)
    ]);

    return {
      poolStatus: "READY",
      poolAddress: pool.poolAddress,
      mintParams,
      tokenAllowance: {
        requiredAmount: mintParams.tokenAmountDesired,
        currentAllowance: tokenAllowance === null ? null : tokenAllowance.toString(),
        sufficient: tokenAllowance === null ? null : tokenAllowance >= BigInt(mintParams.tokenAmountDesired)
      },
      quoteAllowance: {
        requiredAmount: mintParams.quoteAmountDesired,
        currentAllowance: quoteAllowance === null ? null : quoteAllowance.toString(),
        sufficient: quoteAllowance === null ? null : quoteAllowance >= BigInt(mintParams.quoteAmountDesired)
      }
    };
  } catch (error) {
    const classified = classifyRpcError(error);
    throw new LiquidityPositionError(classified.message, classified.status, classified.code);
  }
}

export async function verifyLiquidityMintTransaction({
  transactionHash,
  walletAddress,
  launchConfig
}: {
  transactionHash: string;
  walletAddress: string;
  launchConfig: {
    id: string;
    creatorAddress: string;
    tokenAddress: string | null;
    symbol: string;
    decimals: number;
    chainId: number;
    liquidityEnabled: boolean;
    liquidityConfig: Prisma.JsonValue | null;
  };
}) {
  if (!isHash(transactionHash)) {
    throw new LiquidityPositionError("transactionHash must be valid", 400, "INVALID_TRANSACTION_HASH");
  }

  const existing = await prisma.liquidityPosition.findUnique({
    where: { transactionHash: transactionHash.toLowerCase() }
  });
  if (existing) {
    await updateLaunchConfigLiquidityPosition(launchConfig.id, existing);
    return existing;
  }

  const lifecycleConfig = buildPoolLifecycleConfig(launchConfig);
  const pool = await readPoolLifecycleState(lifecycleConfig);
  if (!pool.poolAddress || !pool.initialized || pool.tick === null) {
    throw new LiquidityPositionError("Pool must be initialized before adding liquidity.", 400, "POOL_NOT_INITIALIZED");
  }

  const expected = calculateExpectedMintParams(launchConfig, lifecycleConfig, pool.tick, walletAddress);
  const verified = await verifyMintOnChain({
    transactionHash,
    walletAddress,
    lifecycleConfig,
    expected,
    poolAddress: pool.poolAddress
  });
  const existingPosition = await prisma.liquidityPosition.findUnique({
    where: {
      chainId_positionTokenId: {
        chainId: verified.chainId,
        positionTokenId: verified.positionTokenId
      }
    }
  });
  const existingKey = getExistingLiquidityPositionKey({
    byTransactionHash: null,
    byPositionTokenId: existingPosition
  });

  if (existingKey === "positionTokenId" && existingPosition) {
    await updateLaunchConfigLiquidityPosition(launchConfig.id, existingPosition);
    return existingPosition;
  }

  const saved = await prisma.liquidityPosition.upsert({
    where: { transactionHash: verified.transactionHash },
    create: verified,
    update: {}
  });
  await updateLaunchConfigLiquidityPosition(launchConfig.id, saved);

  return saved;
}

export function calculateExpectedMintParams(
  launchConfig: { liquidityConfig: Prisma.JsonValue | null },
  lifecycleConfig: PoolLifecycleConfig,
  currentTick: number,
  walletAddress: string
) {
  const amounts = readLiquidityAmounts(launchConfig.liquidityConfig);

  return calculateLiquidityMintParams({
    tokenAddress: lifecycleConfig.tokenAddress,
    quoteTokenAddress: lifecycleConfig.quoteTokenAddress,
    tokenDecimals: lifecycleConfig.tokenDecimals,
    quoteTokenDecimals: lifecycleConfig.quoteTokenDecimals,
    feeTier: lifecycleConfig.feeTier,
    currentTick,
    tokenLiquidity: amounts.tokenLiquidity,
    quoteLiquidity: amounts.quoteLiquidity,
    recipient: walletAddress,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 300)
  });
}

export function getLiquidityStatus(preparation: LiquidityPreparation) {
  return getLiquidityPositionLifecycleStatus({ preparation });
}

export function getLiquidityPositionLifecycleStatus({
  preparation,
  hasActivePosition = false,
  errorCode = null
}: {
  preparation: LiquidityPreparation | null;
  hasActivePosition?: boolean;
  errorCode?: string | null;
}): LiquidityPositionLifecycleStatus {
  if (hasActivePosition) {
    return "ACTIVE";
  }

  if (errorCode) {
    return isRecoverableLiquidityError(errorCode) ? "RECOVERY_REQUIRED" : "FAILED";
  }

  if (!preparation) {
    return "NOT_CREATED";
  }

  if (preparation.poolStatus !== "READY" || !preparation.mintParams) {
    return "NOT_CREATED";
  }

  if (preparation.tokenAllowance.sufficient === false || preparation.quoteAllowance.sufficient === false) {
    return "APPROVAL_REQUIRED";
  }

  if (preparation.tokenAllowance.sufficient === true && preparation.quoteAllowance.sufficient === true) {
    return "MINT_READY";
  }

  return "RECOVERY_REQUIRED";
}

export function isRecoverableLiquidityError(code: string) {
  return code === "RPC_RATE_LIMITED" || code === "RPC_TIMEOUT" || code === "RPC_UNAVAILABLE" || code === "NETWORK_ERROR";
}

export function getExistingLiquidityPositionKey({
  byTransactionHash,
  byPositionTokenId
}: {
  byTransactionHash: unknown | null;
  byPositionTokenId: unknown | null;
}) {
  if (byTransactionHash) {
    return "transactionHash";
  }

  if (byPositionTokenId) {
    return "positionTokenId";
  }

  return null;
}

async function verifyMintOnChain({
  transactionHash,
  walletAddress,
  lifecycleConfig,
  expected,
  poolAddress
}: {
  transactionHash: string;
  walletAddress: string;
  lifecycleConfig: PoolLifecycleConfig;
  expected: LiquidityMintParams;
  poolAddress: string;
}): Promise<VerifiedLiquidityPosition> {
  const client = getBaseMainnetClient();
  const expectedWallet = normalizeAddress(walletAddress);

  try {
    const [chainId, transaction, receipt] = await Promise.all([
      client.getChainId(),
      client.getTransaction({ hash: transactionHash as Hash }).catch(() => null),
      client.getTransactionReceipt({ hash: transactionHash as Hash }).catch(() => null)
    ]);

    if (chainId !== BASE_MAINNET_CHAIN_ID) {
      throw new LiquidityPositionError("Invalid network. Expected Base Mainnet.", 400, "INVALID_NETWORK");
    }

    if (!transaction || !receipt) {
      throw new LiquidityPositionError("Liquidity transaction was not found.", 404, "TRANSACTION_NOT_FOUND");
    }

    if (normalizeAddress(transaction.from) !== expectedWallet) {
      throw new LiquidityPositionError("Wallet does not match transaction sender.", 403, "UNAUTHORIZED");
    }

    if (!transaction.to || normalizeAddress(transaction.to) !== normalizeAddress(UNISWAP_V3_POSITION_MANAGER_ADDRESS)) {
      throw new LiquidityPositionError("Transaction did not call NonfungiblePositionManager.", 400, "INVALID_POSITION_MANAGER");
    }

    if (receipt.status !== "success") {
      throw new LiquidityPositionError("Liquidity mint transaction reverted.", 400, "TRANSACTION_REVERTED");
    }

    const decoded = decodeFunctionData({
      abi: UNISWAP_V3_POSITION_MANAGER_ABI,
      data: transaction.input
    });
    if (decoded.functionName !== "mint") {
      throw new LiquidityPositionError("Transaction calldata is not mint.", 400, "INVALID_CALLDATA");
    }

    const [params] = decoded.args;
    assertMintParamsMatch(params, expected);
    const tokenId = extractPositionTokenId(receipt.logs, expectedWallet);
    const liquidityEvent = extractIncreaseLiquidityEvent(receipt.logs, tokenId);

    const position = await client.readContract({
      address: UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      abi: UNISWAP_V3_POSITION_MANAGER_ABI,
      functionName: "positions",
      args: [tokenId]
    });
    const owner = await client.readContract({
      address: UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      abi: UNISWAP_V3_POSITION_MANAGER_ABI,
      functionName: "ownerOf",
      args: [tokenId]
    });
    const [, , positionToken0, positionToken1, positionFee, positionTickLower, positionTickUpper, positionLiquidity] = position;

    if (normalizeAddress(owner) !== expectedWallet) {
      throw new LiquidityPositionError("Position owner does not match wallet.", 400, "LIQUIDITY_POSITION_OWNER_MISMATCH");
    }

    if (
      normalizeAddress(positionToken0) !== expected.token0 ||
      normalizeAddress(positionToken1) !== expected.token1 ||
      Number(positionFee) !== lifecycleConfig.feeTier ||
      Number(positionTickLower) !== expected.tickLower ||
      Number(positionTickUpper) !== expected.tickUpper ||
      positionLiquidity <= 0n
    ) {
      throw new LiquidityPositionError("Position data does not match expected mint parameters.", 400, "LIQUIDITY_POSITION_MISMATCH");
    }

    return {
      positionTokenId: tokenId.toString(),
      positionOwner: expectedWallet,
      poolAddress,
      chainId,
      launchConfigId: lifecycleConfig.launchConfigId,
      token0Address: expected.token0,
      token1Address: expected.token1,
      feeTier: lifecycleConfig.feeTier,
      tickLower: expected.tickLower,
      tickUpper: expected.tickUpper,
      liquidity: positionLiquidity.toString(),
      amount0: liquidityEvent.amount0.toString(),
      amount1: liquidityEvent.amount1.toString(),
      transactionHash: transactionHash.toLowerCase(),
      blockNumber: receipt.blockNumber.toString()
    };
  } catch (error) {
    if (error instanceof LiquidityPositionError) {
      throw error;
    }

    const classified = classifyRpcError(error);
    throw new LiquidityPositionError(classified.message, classified.status, classified.code);
  }
}

function assertMintParamsMatch(params: {
  token0: Address;
  token1: Address;
  fee: number;
  tickLower: number;
  tickUpper: number;
  amount0Desired: bigint;
  amount1Desired: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  recipient: Address;
}, expected: LiquidityMintParams) {
  if (
    normalizeAddress(params.token0) !== expected.token0 ||
    normalizeAddress(params.token1) !== expected.token1 ||
    Number(params.fee) !== expected.fee ||
    Number(params.tickLower) !== expected.tickLower ||
    Number(params.tickUpper) !== expected.tickUpper ||
    params.amount0Desired.toString() !== expected.amount0Desired ||
    params.amount1Desired.toString() !== expected.amount1Desired ||
    params.amount0Min.toString() !== expected.amount0Min ||
    params.amount1Min.toString() !== expected.amount1Min ||
    normalizeAddress(params.recipient) !== expected.recipient
  ) {
    throw new LiquidityPositionError("Mint calldata does not match expected liquidity configuration.", 400, "INVALID_CALLDATA");
  }
}

export function readLiquidityAmounts(liquidityConfig: Prisma.JsonValue | null) {
  if (!liquidityConfig || typeof liquidityConfig !== "object" || Array.isArray(liquidityConfig)) {
    throw new LiquidityPositionError("Liquidity configuration is required", 400, "LIQUIDITY_CONFIG_REQUIRED");
  }

  const record = liquidityConfig as Record<string, unknown>;
  const tokenLiquidity = typeof record.tokenLiquidity === "string" ? record.tokenLiquidity : "";
  const quoteLiquidity = typeof record.quoteLiquidity === "string" ? record.quoteLiquidity : "";

  if (!tokenLiquidity || !quoteLiquidity) {
    throw new LiquidityPositionError("Token and quote liquidity amounts are required", 400, "LIQUIDITY_CONFIG_REQUIRED");
  }

  return { tokenLiquidity, quoteLiquidity };
}

export function extractPositionTokenId(logs: Array<Pick<Log, "address" | "data" | "topics">>, owner: string) {
  const event = logs
    .filter((log) => normalizeAddress(log.address) === normalizeAddress(UNISWAP_V3_POSITION_MANAGER_ADDRESS))
    .map((log) => {
      try {
        return decodeEventLog({
          abi: UNISWAP_V3_POSITION_MANAGER_ABI,
          data: log.data,
          topics: [...log.topics] as [] | [Hex, ...Hex[]]
        });
      } catch {
        return null;
      }
    })
    .find(
      (log) =>
        log?.eventName === "Transfer" &&
        normalizeAddress(log.args.from) === normalizeAddress(zeroAddress) &&
        normalizeAddress(log.args.to) === normalizeAddress(owner)
    );

  if (!event || event.eventName !== "Transfer") {
    throw new LiquidityPositionError("LIQUIDITY_POSITION_NOT_FOUND", 400, "LIQUIDITY_POSITION_NOT_FOUND");
  }

  return event.args.tokenId;
}

export function extractIncreaseLiquidityEvent(logs: Array<Pick<Log, "address" | "data" | "topics">>, tokenId: bigint) {
  const event = logs
    .filter((log) => normalizeAddress(log.address) === normalizeAddress(UNISWAP_V3_POSITION_MANAGER_ADDRESS))
    .map((log) => {
      try {
        return decodeEventLog({
          abi: UNISWAP_V3_POSITION_MANAGER_ABI,
          data: log.data,
          topics: [...log.topics] as [] | [Hex, ...Hex[]]
        });
      } catch {
        return null;
      }
    })
    .find((log) => log?.eventName === "IncreaseLiquidity" && log.args.tokenId === tokenId);

  if (!event || event.eventName !== "IncreaseLiquidity") {
    throw new LiquidityPositionError("IncreaseLiquidity event was not found.", 400, "LIQUIDITY_EVENT_NOT_FOUND");
  }

  return {
    liquidity: event.args.liquidity,
    amount0: event.args.amount0,
    amount1: event.args.amount1
  };
}

async function updateLaunchConfigLiquidityPosition(launchConfigId: string, position: {
  positionTokenId: string;
  transactionHash: string;
  liquidity: string;
  amount0: string;
  amount1: string;
}) {
  const existing = await prisma.tokenLaunchConfig.findUnique({
    where: { id: launchConfigId },
    select: { liquidityConfig: true }
  });
  const current =
    existing?.liquidityConfig && typeof existing.liquidityConfig === "object" && !Array.isArray(existing.liquidityConfig)
      ? (existing.liquidityConfig as Record<string, unknown>)
      : {};

  await prisma.tokenLaunchConfig.update({
    where: { id: launchConfigId },
    data: {
      liquidityConfig: {
        ...current,
        liquidityStatus: "ACTIVE",
        positionTokenId: position.positionTokenId,
        positionLiquidity: position.liquidity,
        positionAmount0: position.amount0,
        positionAmount1: position.amount1,
        liquidityTransactionHash: position.transactionHash,
        liquidityAddedAt: new Date().toISOString()
      } as Prisma.InputJsonValue
    }
  });
}

function blockedPreparation(poolStatus: "POOL_NOT_CREATED" | "POOL_NOT_INITIALIZED", poolAddress: string | null): LiquidityPreparation {
  return {
    poolStatus,
    poolAddress,
    mintParams: null,
    tokenAllowance: {
      requiredAmount: "0",
      currentAllowance: null,
      sufficient: null
    },
    quoteAllowance: {
      requiredAmount: "0",
      currentAllowance: null,
      sufficient: null
    }
  };
}
