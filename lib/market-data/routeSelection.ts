import { isAddress, zeroAddress, type Address } from "viem";
import { getBaseMainnetClient } from "../baseMainnetClient";
import { normalizeAddress } from "../tokenValidation";
import {
  BASE_USDC_ADDRESS,
  BASE_WETH_ADDRESS,
  TRADING_CHAIN_ID,
  UNISWAP_V3_FACTORY_ADDRESS,
  UNISWAP_V3_FEE_TIERS
} from "../trading/constants";
import { UNISWAP_V3_FACTORY_ABI, UNISWAP_V3_POOL_ABI } from "../trading/abis";
import { classifyRpcError, withRpcTimeout } from "../trading/rpc";
import { MarketDataError } from "./types";

export type TradablePoolStatus = "POOL_NOT_FOUND" | "INVALID_POOL" | "POOL_UNINITIALIZED" | "NO_LIQUIDITY" | "TRADABLE" | "RPC_UNAVAILABLE";
export type MarketQuoteToken = "USDC" | "WETH" | "OTHER";

export type TradablePoolCandidate = {
  poolAddress: string | null;
  token0Address: string | null;
  token1Address: string | null;
  feeTier: number;
  quoteToken: MarketQuoteToken;
  quoteTokenAddress: string;
  baseTokenAddress: string;
  liquidity: string | null;
  sqrtPriceX96: string | null;
  tick: number | null;
  price: string | null;
  exists: boolean;
  initialized: boolean;
  tradable: boolean;
  status: TradablePoolStatus;
  errorCode: string | null;
};

export type TradableRouteCandidate = {
  type: "direct" | "two_hop";
  tokens: string[];
  pools: TradablePoolCandidate[];
  feeTiers: number[];
  poolAddresses: string[];
  tradable: boolean;
  status: TradablePoolStatus;
};

export type TradableMarketResult = {
  chainId: number;
  tokenAddress: string;
  tokenIn: string;
  tokenOut: string;
  candidates: TradablePoolCandidate[];
  bestPool: TradablePoolCandidate | null;
  routes: TradableRouteCandidate[];
  bestRoute: TradableRouteCandidate | null;
  tradable: boolean;
  errorCode: string | null;
};

type PoolReader = ReturnType<typeof getBaseMainnetClient>;

const QUOTE_TOKENS: Array<{ symbol: MarketQuoteToken; address: Address }> = [
  { symbol: "USDC", address: BASE_USDC_ADDRESS },
  { symbol: "WETH", address: BASE_WETH_ADDRESS }
];

export class MarketRouteService {
  constructor(private readonly client: PoolReader = getBaseMainnetClient()) {}

  async getTradableMarket({
    tokenIn,
    tokenOut
  }: {
    tokenIn: string;
    tokenOut: string;
  }): Promise<TradableMarketResult> {
    const normalizedTokenIn = assertAddress(tokenIn);
    const normalizedTokenOut = assertAddress(tokenOut);

    if (normalizedTokenIn === normalizedTokenOut) {
      throw new MarketDataError("tokenIn and tokenOut must be different", 400, "INVALID_PAIR");
    }

    const chainId = Number(await withRpcTimeout(this.client.getChainId()));
    if (chainId !== TRADING_CHAIN_ID) {
      throw new MarketDataError("chainId must be 8453", 400, "INVALID_CHAIN");
    }

    const direct = await this.discoverPair(normalizedTokenIn, normalizedTokenOut, quoteSymbolFor(normalizedTokenOut));
    const tokenAddress = inferMarketToken(normalizedTokenIn, normalizedTokenOut);
    const quoteCandidates = await Promise.all(
      QUOTE_TOKENS
        .filter((quote) => quote.address.toLowerCase() !== normalizedTokenIn && quote.address.toLowerCase() !== normalizedTokenOut)
        .map((quote) => this.discoverPair(tokenAddress, normalizeAddress(quote.address), quote.symbol))
    );
    const bridgeCandidates =
      normalizedTokenIn !== normalizeAddress(BASE_WETH_ADDRESS) &&
      normalizedTokenOut !== normalizeAddress(BASE_WETH_ADDRESS) &&
      (normalizedTokenIn === normalizeAddress(BASE_USDC_ADDRESS) || normalizedTokenOut === normalizeAddress(BASE_USDC_ADDRESS))
        ? await this.discoverPair(normalizeAddress(BASE_WETH_ADDRESS), normalizeAddress(BASE_USDC_ADDRESS), "USDC")
        : [];
    const candidates = [...direct, ...quoteCandidates.flat()].sort(compareCandidates);
    const routes = buildRoutes({
      tokenIn: normalizedTokenIn,
      tokenOut: normalizedTokenOut,
      direct,
      candidates: [...candidates, ...bridgeCandidates]
    });
    const bestRoute = selectBestRoute(routes);
    const bestPool = bestRoute?.pools[0] || candidates.find((candidate) => candidate.tradable) || null;

    return {
      chainId,
      tokenAddress,
      tokenIn: normalizedTokenIn,
      tokenOut: normalizedTokenOut,
      candidates,
      routes,
      bestRoute,
      bestPool,
      tradable: Boolean(bestRoute),
      errorCode: candidates.some((candidate) => candidate.errorCode) ? candidates.find((candidate) => candidate.errorCode)?.errorCode || null : null
    };
  }

  async getTokenMarkets(tokenAddress: string) {
    const token = assertAddress(tokenAddress);
    const chainId = Number(await withRpcTimeout(this.client.getChainId()));
    if (chainId !== TRADING_CHAIN_ID) {
      throw new MarketDataError("chainId must be 8453", 400, "INVALID_CHAIN");
    }

    const candidateGroups = await Promise.all(
      QUOTE_TOKENS
        .filter((quote) => normalizeAddress(quote.address) !== token)
        .map((quote) => this.discoverPair(token, normalizeAddress(quote.address), quote.symbol))
    );
    const bridgeCandidates = await this.discoverPair(normalizeAddress(BASE_WETH_ADDRESS), normalizeAddress(BASE_USDC_ADDRESS), "USDC");
    const candidates = candidateGroups.flat().sort(compareCandidates);
    const routes = buildTokenRoutes(token, [...candidates, ...bridgeCandidates]);
    const bestRoute = selectBestRoute(routes);
    const bestPool = bestRoute?.pools[0] || candidates.find((candidate) => candidate.tradable) || null;

    return {
      chainId,
      tokenAddress: token,
      candidates,
      routes,
      bestRoute,
      bestPool,
      tradable: Boolean(bestRoute),
      errorCode: candidates.some((candidate) => candidate.errorCode) ? candidates.find((candidate) => candidate.errorCode)?.errorCode || null : null
    };
  }

  private async discoverPair(tokenAddress: string, quoteTokenAddress: string, quoteToken: MarketQuoteToken) {
    const candidates: TradablePoolCandidate[] = [];

    for (const feeTier of UNISWAP_V3_FEE_TIERS) {
      candidates.push(await this.discoverPool(tokenAddress, quoteTokenAddress, quoteToken, feeTier));
    }

    return candidates;
  }

  private async discoverPool(
    baseTokenAddress: string,
    quoteTokenAddress: string,
    quoteToken: MarketQuoteToken,
    feeTier: number
  ): Promise<TradablePoolCandidate> {
    const fallback = buildCandidate({
      baseTokenAddress,
      quoteTokenAddress,
      quoteToken,
      feeTier,
      status: "POOL_NOT_FOUND"
    });

    try {
      const poolAddress = await withRpcTimeout(
        this.client.readContract({
          address: UNISWAP_V3_FACTORY_ADDRESS,
          abi: UNISWAP_V3_FACTORY_ABI,
          functionName: "getPool",
          args: [baseTokenAddress as Address, quoteTokenAddress as Address, feeTier]
        })
      );

      if (poolAddress === zeroAddress) {
        return fallback;
      }

      const [token0, token1, poolFee, liquidity, slot0] = await withRpcTimeout(
        this.client.multicall({
          allowFailure: false,
          contracts: [
            { address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "token0" },
            { address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "token1" },
            { address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "fee" },
            { address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "liquidity" },
            { address: poolAddress, abi: UNISWAP_V3_POOL_ABI, functionName: "slot0" }
          ]
        })
      );
      const normalizedToken0 = normalizeAddress(token0);
      const normalizedToken1 = normalizeAddress(token1);
      const pairMatches =
        (normalizedToken0 === baseTokenAddress && normalizedToken1 === quoteTokenAddress) ||
        (normalizedToken0 === quoteTokenAddress && normalizedToken1 === baseTokenAddress);
      const [sqrtPriceX96, tick] = slot0;

      if (!pairMatches || Number(poolFee) !== feeTier) {
        return buildCandidate({
          ...fallback,
          poolAddress: normalizeAddress(poolAddress),
          token0Address: normalizedToken0,
          token1Address: normalizedToken1,
          exists: true,
          status: "INVALID_POOL",
          errorCode: "INVALID_POOL"
        });
      }

      const initialized = sqrtPriceX96 > 0n;
      const hasLiquidity = liquidity > 0n;
      const status: TradablePoolStatus = !initialized ? "POOL_UNINITIALIZED" : !hasLiquidity ? "NO_LIQUIDITY" : "TRADABLE";

      return buildCandidate({
        poolAddress: normalizeAddress(poolAddress),
        token0Address: normalizedToken0,
        token1Address: normalizedToken1,
        feeTier,
        quoteToken,
        quoteTokenAddress,
        baseTokenAddress,
        liquidity: liquidity.toString(),
        sqrtPriceX96: sqrtPriceX96.toString(),
        tick: Number(tick),
        price: initialized ? calculatePriceFromSqrtPriceX96(sqrtPriceX96).toString() : null,
        exists: true,
        initialized,
        tradable: status === "TRADABLE",
        status,
        errorCode: null
      });
    } catch (error) {
      const classified = classifyRpcError(error);
      return buildCandidate({
        ...fallback,
        status: "RPC_UNAVAILABLE",
        errorCode: classified.code
      });
    }
  }
}

export function getMarketRouteService() {
  return new MarketRouteService();
}

export function selectBestPool(candidates: TradablePoolCandidate[]) {
  return [...candidates].sort(compareCandidates).find((candidate) => candidate.tradable) || null;
}

export function selectBestRoute(routes: TradableRouteCandidate[]) {
  return [...routes].sort(compareRoutes).find((route) => route.tradable) || null;
}

export function compareCandidates(left: TradablePoolCandidate, right: TradablePoolCandidate) {
  return (
    scoreTradable(right) - scoreTradable(left) ||
    quotePriority(right.quoteToken) - quotePriority(left.quoteToken) ||
    compareBigIntString(right.liquidity, left.liquidity) ||
    feePriority(left.feeTier) - feePriority(right.feeTier) ||
    String(left.poolAddress || "").localeCompare(String(right.poolAddress || ""))
  );
}

function buildCandidate(input: Partial<TradablePoolCandidate> & {
  baseTokenAddress: string;
  quoteTokenAddress: string;
  quoteToken: MarketQuoteToken;
  feeTier: number;
}): TradablePoolCandidate {
  return {
    poolAddress: input.poolAddress ?? null,
    token0Address: input.token0Address ?? null,
    token1Address: input.token1Address ?? null,
    feeTier: input.feeTier,
    quoteToken: input.quoteToken,
    quoteTokenAddress: input.quoteTokenAddress,
    baseTokenAddress: input.baseTokenAddress,
    liquidity: input.liquidity ?? null,
    sqrtPriceX96: input.sqrtPriceX96 ?? null,
    tick: input.tick ?? null,
    price: input.price ?? null,
    exists: input.exists ?? false,
    initialized: input.initialized ?? false,
    tradable: input.tradable ?? false,
    status: input.status ?? "POOL_NOT_FOUND",
    errorCode: input.errorCode ?? null
  };
}

function buildTokenRoutes(tokenAddress: string, candidates: TradablePoolCandidate[]) {
  const usdc = normalizeAddress(BASE_USDC_ADDRESS);
  const weth = normalizeAddress(BASE_WETH_ADDRESS);
  return buildRoutes({
    tokenIn: tokenAddress,
    tokenOut: usdc,
    direct: candidates.filter((candidate) => candidate.quoteTokenAddress === usdc),
    candidates,
    bridgeToken: weth
  });
}

function buildRoutes({
  tokenIn,
  tokenOut,
  direct,
  candidates,
  bridgeToken = normalizeAddress(BASE_WETH_ADDRESS)
}: {
  tokenIn: string;
  tokenOut: string;
  direct: TradablePoolCandidate[];
  candidates: TradablePoolCandidate[];
  bridgeToken?: string;
}): TradableRouteCandidate[] {
  const routes: TradableRouteCandidate[] = [];
  const directPools = direct.filter((candidate) => candidate.tradable && routePairMatches(candidate, tokenIn, tokenOut));
  for (const pool of directPools) {
    routes.push({
      type: "direct",
      tokens: [tokenIn, tokenOut],
      pools: [pool],
      feeTiers: [pool.feeTier],
      poolAddresses: pool.poolAddress ? [pool.poolAddress] : [],
      tradable: true,
      status: "TRADABLE"
    });
  }

  if (tokenIn !== bridgeToken && tokenOut !== bridgeToken) {
    const firstHopPools = candidates.filter((candidate) => candidate.tradable && routePairMatches(candidate, tokenIn, bridgeToken));
    const secondHopPools = candidates.filter((candidate) => candidate.tradable && routePairMatches(candidate, bridgeToken, tokenOut));

    for (const firstHop of firstHopPools) {
      for (const secondHop of secondHopPools) {
        routes.push({
          type: "two_hop",
          tokens: [tokenIn, bridgeToken, tokenOut],
          pools: [firstHop, secondHop],
          feeTiers: [firstHop.feeTier, secondHop.feeTier],
          poolAddresses: [firstHop.poolAddress, secondHop.poolAddress].filter((address): address is string => Boolean(address)),
          tradable: true,
          status: "TRADABLE"
        });
      }
    }
  }

  if (routes.length > 0) {
    return routes.sort(compareRoutes);
  }

  return [
    {
      type: "direct",
      tokens: [tokenIn, tokenOut],
      pools: [],
      feeTiers: [],
      poolAddresses: [],
      tradable: false,
      status: classifyCandidateStatus(direct.length ? direct : candidates)
    }
  ];
}

function routePairMatches(candidate: TradablePoolCandidate, tokenA: string, tokenB: string) {
  return (
    (candidate.token0Address === tokenA && candidate.token1Address === tokenB) ||
    (candidate.token0Address === tokenB && candidate.token1Address === tokenA)
  );
}

function classifyCandidateStatus(candidates: TradablePoolCandidate[]) {
  if (candidates.some((candidate) => candidate.status === "TRADABLE")) {
    return "TRADABLE";
  }

  if (candidates.some((candidate) => candidate.status === "NO_LIQUIDITY")) {
    return "NO_LIQUIDITY";
  }

  if (candidates.some((candidate) => candidate.status === "POOL_UNINITIALIZED")) {
    return "POOL_UNINITIALIZED";
  }

  if (candidates.some((candidate) => candidate.status === "RPC_UNAVAILABLE")) {
    return "RPC_UNAVAILABLE";
  }

  if (candidates.some((candidate) => candidate.status === "INVALID_POOL")) {
    return "INVALID_POOL";
  }

  return "POOL_NOT_FOUND";
}

function compareRoutes(left: TradableRouteCandidate, right: TradableRouteCandidate) {
  return (
    Number(right.tradable) - Number(left.tradable) ||
    routeTypePriority(left.type) - routeTypePriority(right.type) ||
    compareBigIntString(routeLiquidity(right), routeLiquidity(left)) ||
    feePriority(left.feeTiers[0] || 10000) - feePriority(right.feeTiers[0] || 10000) ||
    left.poolAddresses.join(",").localeCompare(right.poolAddresses.join(","))
  );
}

function routeTypePriority(type: TradableRouteCandidate["type"]) {
  return type === "direct" ? 0 : 1;
}

function routeLiquidity(route: TradableRouteCandidate) {
  return route.pools
    .map((pool) => parseBigInt(pool.liquidity))
    .reduce((lowest, value) => (value < lowest ? value : lowest), route.pools[0] ? parseBigInt(route.pools[0].liquidity) : 0n)
    .toString();
}

function assertAddress(address: string) {
  if (!isAddress(address)) {
    throw new MarketDataError("address must be a valid Ethereum address", 400, "INVALID_ADDRESS");
  }

  return normalizeAddress(address);
}

function quoteSymbolFor(address: string): MarketQuoteToken {
  if (address === normalizeAddress(BASE_USDC_ADDRESS)) {
    return "USDC";
  }

  if (address === normalizeAddress(BASE_WETH_ADDRESS)) {
    return "WETH";
  }

  return "OTHER";
}

function inferMarketToken(tokenIn: string, tokenOut: string) {
  if (tokenIn === normalizeAddress(BASE_USDC_ADDRESS) || tokenIn === normalizeAddress(BASE_WETH_ADDRESS)) {
    return tokenOut;
  }

  return tokenIn;
}

function scoreTradable(candidate: TradablePoolCandidate) {
  return candidate.tradable ? 1 : candidate.exists ? 0 : -1;
}

function quotePriority(quoteToken: MarketQuoteToken) {
  if (quoteToken === "USDC") {
    return 3;
  }

  if (quoteToken === "WETH") {
    return 2;
  }

  return 1;
}

function feePriority(feeTier: number) {
  if (feeTier === 500) {
    return 0;
  }

  if (feeTier === 3000) {
    return 1;
  }

  if (feeTier === 100) {
    return 2;
  }

  return 3;
}

function compareBigIntString(left: string | null, right: string | null) {
  const leftValue = parseBigInt(left);
  const rightValue = parseBigInt(right);

  if (leftValue === rightValue) {
    return 0;
  }

  return leftValue > rightValue ? 1 : -1;
}

function parseBigInt(value: string | null) {
  if (!value || !/^\d+$/.test(value)) {
    return 0n;
  }

  return BigInt(value);
}

function calculatePriceFromSqrtPriceX96(sqrtPriceX96: bigint) {
  const q96 = 2n ** 96n;
  return (sqrtPriceX96 * sqrtPriceX96 * 1_000_000_000_000_000_000n) / (q96 * q96);
}
