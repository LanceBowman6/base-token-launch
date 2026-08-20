import { isAddress, zeroAddress, type Address } from "viem";
import { getBaseMainnetClient } from "../baseMainnetClient";
import { normalizeAddress } from "../tokenValidation";
import {
  UNISWAP_V3_FACTORY_ABI,
  UNISWAP_V3_POOL_ABI,
  ERC20_TRADING_ABI
} from "../trading/abis";
import { PLATFORM_TOKEN_ABI } from "../contracts";
import {
  BASE_USDC_ADDRESS,
  BASE_WETH_ADDRESS,
  TRADING_CHAIN_ID,
  UNISWAP_V3_FACTORY_ADDRESS,
  UNISWAP_V3_FEE_TIERS
} from "../trading/constants";
import { classifyRpcError, withRpcTimeout } from "../trading/rpc";
import { MARKET_DATA_SOURCE, type InternalPool } from "./types";

export type MarketActivationStatus = "TOKEN_ONLY" | "POOL_FOUND" | "MARKET_ACTIVE" | "MARKET_DATA_STALE";
export type PoolDiscoveryStatus = "FOUND" | "NOT_FOUND" | "INVALID_POOL" | "RPC_UNAVAILABLE";
export type QuoteTokenSymbol = "USDC" | "WETH";

export type DiscoveredPool = {
  quoteToken: QuoteTokenSymbol;
  quoteTokenAddress: string;
  feeTier: number;
  status: PoolDiscoveryStatus;
  address: string | null;
  token0Address: string | null;
  token1Address: string | null;
  token0Symbol: string | null;
  token1Symbol: string | null;
  liquidity: string | null;
  sqrtPriceX96: string | null;
  tick: number | null;
  observationIndex: number | null;
  observationCardinality: number | null;
  observationCardinalityNext: number | null;
  codePresent: boolean;
  errorCode: string | null;
};

export type PoolDiscoveryResult = {
  tokenAddress: string;
  chainId: number | null;
  tokenContract: {
    codePresent: boolean;
    name: string | null;
    symbol: string | null;
    decimals: number | null;
  };
  status: MarketActivationStatus;
  usdcPools: DiscoveredPool[];
  wethPools: DiscoveredPool[];
  foundPools: DiscoveredPool[];
  errorCode: string | null;
};

type PoolReader = ReturnType<typeof getBaseMainnetClient>;

export class PoolDiscoveryService {
  constructor(private readonly client: PoolReader = getBaseMainnetClient()) {}

  async discoverTokenPools(tokenAddress: string): Promise<PoolDiscoveryResult> {
    const token = assertAddress(tokenAddress);
    const result: PoolDiscoveryResult = {
      tokenAddress: token,
      chainId: null,
      tokenContract: {
        codePresent: false,
        name: null,
        symbol: null,
        decimals: null
      },
      status: "TOKEN_ONLY",
      usdcPools: [],
      wethPools: [],
      foundPools: [],
      errorCode: null
    };

    try {
      const [chainId, tokenCode, tokenName, tokenSymbol, tokenDecimals] = await withRpcTimeout(
        Promise.all([
          this.client.getChainId(),
          this.client.getCode({ address: token as Address }),
          this.client.readContract({
            address: token as Address,
            abi: PLATFORM_TOKEN_ABI,
            functionName: "name"
          }),
          this.client.readContract({
            address: token as Address,
            abi: ERC20_TRADING_ABI,
            functionName: "symbol"
          }),
          this.client.readContract({
            address: token as Address,
            abi: ERC20_TRADING_ABI,
            functionName: "decimals"
          })
        ])
      );

      result.chainId = Number(chainId);
      result.tokenContract = {
        codePresent: Boolean(tokenCode && tokenCode !== "0x"),
        name: String(tokenName),
        symbol: String(tokenSymbol),
        decimals: Number(tokenDecimals)
      };
    } catch (error) {
      const classified = classifyRpcError(error);
      result.errorCode = classified.code;
      return result;
    }

    const [usdcPools, wethPools] = await Promise.all([
      this.discoverPair(token, normalizeAddress(BASE_USDC_ADDRESS), "USDC"),
      this.discoverPair(token, normalizeAddress(BASE_WETH_ADDRESS), "WETH")
    ]);
    result.usdcPools = usdcPools;
    result.wethPools = wethPools;
    result.foundPools = [...usdcPools, ...wethPools].filter((pool) => pool.status === "FOUND");
    result.status = result.foundPools.length > 0 ? "POOL_FOUND" : "TOKEN_ONLY";

    return result;
  }

  private async discoverPair(tokenAddress: string, quoteTokenAddress: string, quoteToken: QuoteTokenSymbol) {
    const pools: DiscoveredPool[] = [];

    for (const feeTier of UNISWAP_V3_FEE_TIERS) {
      pools.push(await this.discoverPool(tokenAddress, quoteTokenAddress, quoteToken, feeTier));
    }

    return pools;
  }

  private async discoverPool(
    tokenAddress: string,
    quoteTokenAddress: string,
    quoteToken: QuoteTokenSymbol,
    feeTier: number
  ): Promise<DiscoveredPool> {
    const basePool: DiscoveredPool = {
      quoteToken,
      quoteTokenAddress,
      feeTier,
      status: "NOT_FOUND",
      address: null,
      token0Address: null,
      token1Address: null,
      token0Symbol: null,
      token1Symbol: null,
      liquidity: null,
      sqrtPriceX96: null,
      tick: null,
      observationIndex: null,
      observationCardinality: null,
      observationCardinalityNext: null,
      codePresent: false,
      errorCode: null
    };

    try {
      const poolAddress = await withRpcTimeout(
        this.client.readContract({
          address: UNISWAP_V3_FACTORY_ADDRESS,
          abi: UNISWAP_V3_FACTORY_ABI,
          functionName: "getPool",
          args: [tokenAddress as Address, quoteTokenAddress as Address, feeTier]
        })
      );

      if (poolAddress === zeroAddress) {
        return basePool;
      }

      const [code, token0, token1, poolFee, liquidity, slot0, targetSymbol, quoteSymbol] = await withRpcTimeout(
        Promise.all([
          this.client.getCode({ address: poolAddress }),
          this.client.readContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "token0" }),
          this.client.readContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "token1" }),
          this.client.readContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "fee" }),
          this.client.readContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "liquidity" }),
          this.client.readContract({ address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "slot0" }),
          this.client.readContract({ address: tokenAddress as Address, abi: ERC20_TRADING_ABI, functionName: "symbol" }),
          this.client.readContract({ address: quoteTokenAddress as Address, abi: ERC20_TRADING_ABI, functionName: "symbol" })
        ])
      );
      const normalizedToken0 = normalizeAddress(token0);
      const normalizedToken1 = normalizeAddress(token1);
      const pairMatches =
        (normalizedToken0 === tokenAddress && normalizedToken1 === quoteTokenAddress) ||
        (normalizedToken0 === quoteTokenAddress && normalizedToken1 === tokenAddress);
      const codePresent = Boolean(code && code !== "0x");
      const valid = codePresent && pairMatches && Number(poolFee) === feeTier;
      const tokenIsToken0 = normalizedToken0 === tokenAddress;
      const [sqrtPriceX96, tick, observationIndex, observationCardinality, observationCardinalityNext] = slot0;

      return {
        ...basePool,
        status: valid ? "FOUND" : "INVALID_POOL",
        address: normalizeAddress(poolAddress),
        token0Address: normalizedToken0,
        token1Address: normalizedToken1,
        token0Symbol: tokenIsToken0 ? String(targetSymbol) : String(quoteSymbol),
        token1Symbol: tokenIsToken0 ? String(quoteSymbol) : String(targetSymbol),
        liquidity: liquidity.toString(),
        sqrtPriceX96: sqrtPriceX96.toString(),
        tick: Number(tick),
        observationIndex: Number(observationIndex),
        observationCardinality: Number(observationCardinality),
        observationCardinalityNext: Number(observationCardinalityNext),
        codePresent,
        errorCode: valid ? null : "INVALID_POOL"
      };
    } catch (error) {
      const classified = classifyRpcError(error);
      return {
        ...basePool,
        status: "RPC_UNAVAILABLE",
        errorCode: classified.code
      };
    }
  }
}

export function discoveredPoolToInternalPool(pool: DiscoveredPool): InternalPool | null {
  if (pool.status !== "FOUND" || !pool.address || !pool.token0Address || !pool.token1Address) {
    return null;
  }

  return {
    chainId: TRADING_CHAIN_ID,
    address: pool.address,
    dex: "Uniswap V3",
    version: "v3",
    token0Address: pool.token0Address,
    token1Address: pool.token1Address,
    token0Symbol: pool.token0Symbol,
    token1Symbol: pool.token1Symbol,
    feeTier: pool.feeTier,
    priceUsd: null,
    liquidityUsd: null,
    volume24hUsd: null,
    source: MARKET_DATA_SOURCE,
    lastSyncedAt: new Date()
  };
}

export function getPoolDiscoveryService() {
  return new PoolDiscoveryService();
}

function assertAddress(address: string) {
  if (!isAddress(address)) {
    throw new Error("address must be a valid Ethereum address");
  }

  return normalizeAddress(address);
}
