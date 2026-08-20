import { Prisma } from "@prisma/client";
import { isAddress } from "viem";
import { prisma } from "../prisma";
import { normalizeAddress } from "../tokenValidation";
import { GeckoTerminalProvider } from "./geckoterminal";
import {
  BASE_MAINNET_MARKET_CHAIN_ID,
  MARKET_DATA_SOURCE,
  MarketDataError,
  type InternalMarketToken,
  type InternalPool,
  type MarketDataProvider
} from "./types";
import type { MarketSortOption, MarketSourceFilter } from "./query";
import type { MarketRankingType } from "./query";
import type { OhlcvRangeParam, OhlcvTimeframeParam } from "./query";
import type { InternalCandle } from "./types";
import {
  freshestCandleUpdate,
  getOhlcvCacheDecision,
  groupCandlesByPool,
  isUniswapV3Pool,
  selectCachedCandleFallback,
  type OhlcvCacheDecision
} from "./ohlcvCache";
import { calculateTradingStats } from "../trading/analytics";
import {
  discoveredPoolToInternalPool,
  getPoolDiscoveryService,
  type MarketActivationStatus,
  type PoolDiscoveryResult
} from "./poolDiscovery";
import { getMarketRouteService, type TradableMarketResult, type TradablePoolCandidate } from "./routeSelection";
import { BASE_USDC_ADDRESS, BASE_WETH_ADDRESS, UNISWAP_V3_FEE_TIERS } from "../trading/constants";
import { FEATURED_BASE_EXTERNAL_TOKENS, type FeaturedExternalToken } from "./mainstreamTokens";

const TOKEN_TTL_MS = 5 * 60 * 1000;
const POOL_TTL_MS = 5 * 60 * 1000;
const RANKING_MIN_LIQUIDITY_USD = 100;
const OHLCV_TTL_MS: Record<OhlcvTimeframeParam, number> = {
  "1m": 60 * 1000,
  "5m": 2 * 60 * 1000,
  "15m": 5 * 60 * 1000,
  "1h": 5 * 60 * 1000,
  "4h": 10 * 60 * 1000,
  "1d": 30 * 60 * 1000
};
const RANGE_SECONDS: Record<OhlcvRangeParam, number> = {
  "1H": 60 * 60,
  "4H": 4 * 60 * 60,
  "1D": 24 * 60 * 60,
  "7D": 7 * 24 * 60 * 60,
  "30D": 30 * 24 * 60 * 60
};
const TIMEFRAME_SECONDS: Record<OhlcvTimeframeParam, number> = {
  "1m": 60,
  "5m": 5 * 60,
  "15m": 15 * 60,
  "1h": 60 * 60,
  "4h": 4 * 60 * 60,
  "1d": 24 * 60 * 60
};
const OHLCV_PROVIDER_POOL_ATTEMPT_LIMIT = 2;
const OHLCV_ROUTE_SELECTION_TIMEOUT_MS = 1500;

export type TokenMarketStatusInput = {
  hasMarketToken: boolean;
  poolCount: number;
  hasFreshMarketData: boolean;
};

export function getTokenMarketStatus({
  hasMarketToken,
  poolCount,
  hasFreshMarketData
}: TokenMarketStatusInput): MarketActivationStatus {
  if (hasMarketToken && poolCount > 0 && hasFreshMarketData) {
    return "MARKET_ACTIVE";
  }

  if (hasMarketToken && poolCount > 0 && !hasFreshMarketData) {
    return "MARKET_DATA_STALE";
  }

  if (poolCount > 0) {
    return "POOL_FOUND";
  }

  return "TOKEN_ONLY";
}

export class MarketDataService {
  constructor(
    private readonly provider: MarketDataProvider = new GeckoTerminalProvider(),
    private readonly now = () => new Date()
  ) {}

  async listExploreTokens({
    skip,
    take,
    search,
    source,
    sort
  }: {
    skip: number;
    take: number;
    search: string;
    source: MarketSourceFilter;
    sort: MarketSortOption;
  }) {
    const discoveryStatus = await this.syncExternalSearch(search);

    const [marketTokens, registryTokens] = await Promise.all([
      prisma.marketToken.findMany({
        where: marketTokenWhere(search)
      }),
      prisma.token.findMany({
        where: registryTokenWhere(search),
        select: {
          address: true,
          name: true,
          symbol: true,
          decimals: true,
          source: true,
          logoUrl: true,
          createdAt: true,
          updatedAt: true
        }
      })
    ]);

    const registryByAddress = new Map(registryTokens.map((token) => [token.address, token]));
    const marketByAddress = new Map(marketTokens.map((token) => [token.address, token]));
    const addresses = new Set([...marketByAddress.keys(), ...registryByAddress.keys()]);
    if (addresses.size === 0) {
      return {
        tokens: [],
        total: 0
      };
    }

    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: Array.from(addresses).flatMap((address) => [{ token0Address: address }, { token1Address: address }])
      },
      orderBy: [{ volume24hUsd: { sort: "desc", nulls: "last" } }, { liquidityUsd: { sort: "desc", nulls: "last" } }]
    });
    const marketStates = await this.getCachedTradableStates(Array.from(addresses));
    const platformTrades = await prisma.trade.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        status: "SUCCESS",
        tokenAddress: {
          in: Array.from(addresses)
        },
        timestamp: {
          gte: new Date(this.now().getTime() - 24 * 60 * 60 * 1000)
        }
      }
    });
    const platformStatsByToken = new Map(
      Array.from(addresses).map((address) => [
        address,
        calculateTradingStats(platformTrades.filter((trade) => trade.tokenAddress === address))
      ])
    );

    const rows = Array.from(addresses)
      .map((address) => {
        const marketToken = marketByAddress.get(address) || null;
        const registryToken = registryByAddress.get(address) || null;
        const platformStats = platformStatsByToken.get(address);
        const sourceLabel = registryToken?.source === "PLATFORM_CREATED" ? "PLATFORM_CREATED" : "EXTERNAL";
        const cachedRouteState = marketStates.get(address);
        const cachedRoutePool = cachedRouteState?.bestPoolAddress
          ? pools.find((pool) => pool.address === cachedRouteState.bestPoolAddress)
          : null;
        const bestPool = cachedRoutePool || pools.find((pool) => pool.token0Address === address || pool.token1Address === address) || null;
        const tradable = Boolean(cachedRouteState?.tradable);
        const marketStatus = tradable
          ? "TRADABLE"
          : cachedRouteState?.status || (bestPool ? "NOT_TRADABLE" : "NO_MARKET");

        return {
          id: marketToken?.id || registryToken?.address || address,
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          address,
          name: marketToken?.name || registryToken?.name || "Unknown Token",
          symbol: marketToken?.symbol || registryToken?.symbol || "UNKNOWN",
          decimals: marketToken?.decimals ?? registryToken?.decimals ?? null,
          logoUrl: marketToken?.logoUrl || registryToken?.logoUrl || null,
          priceUsd: decimalToString(marketToken?.priceUsd),
          priceChange24h: decimalToString(marketToken?.priceChange24h),
          volume24hUsd: decimalToString(marketToken?.volume24hUsd),
          liquidityUsd: decimalToString(marketToken?.liquidityUsd),
          marketCapUsd: decimalToString(marketToken?.marketCapUsd),
          fdvUsd: decimalToString(marketToken?.fdvUsd),
          marketSource: marketToken?.source || null,
          source: sourceLabel,
          hasMarketData: Boolean(marketToken),
          tradable,
          marketStatus,
          discoveryStatus,
          platformVolume24hUsd: platformStats?.volumeUsd || "0",
          platformTrades24h: platformStats?.trades || 0,
          pool: bestPool
            ? {
                address: bestPool.address,
                dex: bestPool.dex,
                version: bestPool.version,
                feeTier: bestPool.feeTier,
                token0Symbol: bestPool.token0Symbol,
                token1Symbol: bestPool.token1Symbol,
                liquidityUsd: decimalToString(bestPool.liquidityUsd),
                volume24hUsd: decimalToString(bestPool.volume24hUsd)
              }
            : null,
          lastSyncedAt: marketToken?.lastSyncedAt?.toISOString() || null,
          createdAt: (marketToken?.createdAt || registryToken?.createdAt || new Date()).toISOString(),
          updatedAt: (marketToken?.updatedAt || registryToken?.updatedAt || new Date()).toISOString()
        };
      })
      .filter((row) => {
        if (source === "ALL") {
          return true;
        }

        if (source === "TRADABLE") {
          return row.marketStatus === "TRADABLE";
        }

        return row.source === source;
      })
      .sort((left, right) => compareMarketRows(left, right, sort));

    return {
      tokens: rows.slice(skip, skip + take),
      total: rows.length,
      discoveryStatus
    };
  }

  async getExploreToken(address: string) {
    const normalizedAddress = assertAddress(address);
    await this.syncExternalAddress(normalizedAddress);
    const { tokens } = await this.listExploreTokens({
      skip: 0,
      take: 1,
      search: normalizedAddress,
      source: "ALL",
      sort: "volume_24h"
    });

    return tokens.find((token) => token.address === normalizedAddress) || null;
  }

  async getCachedExploreToken(address: string) {
    const normalizedAddress = assertAddress(address);
    const [marketToken, registryToken, pools, platformTrades] = await Promise.all([
      prisma.marketToken.findUnique({
        where: {
          chainId_address: {
            chainId: BASE_MAINNET_MARKET_CHAIN_ID,
            address: normalizedAddress
          }
        }
      }),
      prisma.token.findUnique({
        where: {
          address: normalizedAddress
        },
        select: {
          address: true,
          name: true,
          symbol: true,
          decimals: true,
          source: true,
          logoUrl: true,
          createdAt: true,
          updatedAt: true
        }
      }),
      prisma.pool.findMany({
        where: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          OR: [{ token0Address: normalizedAddress }, { token1Address: normalizedAddress }]
        },
        orderBy: [{ volume24hUsd: { sort: "desc", nulls: "last" } }, { liquidityUsd: { sort: "desc", nulls: "last" } }]
      }),
      prisma.trade.findMany({
        where: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          status: "SUCCESS",
          tokenAddress: normalizedAddress,
          timestamp: {
            gte: new Date(this.now().getTime() - 24 * 60 * 60 * 1000)
          }
        }
      })
    ]);

    if (!marketToken && !registryToken) {
      return null;
    }

    const platformStats = calculateTradingStats(platformTrades);
    const bestPool = pools[0] || null;
    const sourceLabel = registryToken?.source === "PLATFORM_CREATED" ? "PLATFORM_CREATED" : "EXTERNAL";
    const tradable = pools.some((pool) => numeric(decimalToString(pool.liquidityUsd)) !== null && Number(pool.liquidityUsd) > 0);

    return {
      id: marketToken?.id || registryToken?.address || normalizedAddress,
      chainId: BASE_MAINNET_MARKET_CHAIN_ID,
      address: normalizedAddress,
      name: marketToken?.name || registryToken?.name || "Unknown Token",
      symbol: marketToken?.symbol || registryToken?.symbol || "UNKNOWN",
      decimals: marketToken?.decimals ?? registryToken?.decimals ?? null,
      logoUrl: marketToken?.logoUrl || registryToken?.logoUrl || null,
      priceUsd: decimalToString(marketToken?.priceUsd),
      priceChange24h: decimalToString(marketToken?.priceChange24h),
      volume24hUsd: decimalToString(marketToken?.volume24hUsd),
      liquidityUsd: decimalToString(marketToken?.liquidityUsd),
      marketCapUsd: decimalToString(marketToken?.marketCapUsd),
      fdvUsd: decimalToString(marketToken?.fdvUsd),
      marketSource: marketToken?.source || null,
      source: sourceLabel,
      hasMarketData: Boolean(marketToken),
      tradable,
      marketStatus: tradable ? "TRADABLE" : bestPool ? "NOT_TRADABLE" : "NO_MARKET",
      discoveryStatus: { providerStatus: "CACHE_ONLY", rpcStatus: "CACHE_ONLY", errorCode: null, syncedTokens: 0, syncedPools: 0 },
      platformVolume24hUsd: platformStats.volumeUsd,
      platformTrades24h: platformStats.trades,
      pool: bestPool
        ? {
            address: bestPool.address,
            dex: bestPool.dex,
            version: bestPool.version,
            feeTier: bestPool.feeTier,
            token0Symbol: bestPool.token0Symbol,
            token1Symbol: bestPool.token1Symbol,
            liquidityUsd: decimalToString(bestPool.liquidityUsd),
            volume24hUsd: decimalToString(bestPool.volume24hUsd)
          }
        : null,
      lastSyncedAt: marketToken?.lastSyncedAt?.toISOString() || null,
      createdAt: (marketToken?.createdAt || registryToken?.createdAt || new Date()).toISOString(),
      updatedAt: (marketToken?.updatedAt || registryToken?.updatedAt || new Date()).toISOString()
    };
  }

  async getPlatformToken(address: string) {
    const normalizedAddress = assertAddress(address);

    return prisma.token.findUnique({
      where: {
        address: normalizedAddress
      }
    });
  }

  async listRankedTokens({ type, skip, take }: { type: MarketRankingType; skip: number; take: number }) {
    const { tokens } = await this.listExploreTokens({
      skip: 0,
      take: 100,
      search: "",
      source: "ALL",
      sort: type === "new" ? "newest" : "volume_24h"
    });
    const ranked = rankMarketRows(tokens, type);

    return {
      data: ranked.slice(skip, skip + take),
      total: ranked.length
    };
  }

  async getTokenOhlcv({
    address,
    timeframe,
    range,
    limit
  }: {
    address: string;
    timeframe: OhlcvTimeframeParam;
    range: OhlcvRangeParam;
    limit?: number;
  }) {
    const tokenAddress = assertAddress(address);
    const now = this.now();
    const afterTimestamp = Math.floor(now.getTime() / 1000) - RANGE_SECONDS[range];
    const candidatePools = await this.getCandlePoolCandidates(tokenAddress);

    if (candidatePools.length === 0) {
      return {
        tokenAddress,
        poolAddress: null,
        timeframe,
        range,
        candles: [],
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: false,
        providerStatus: "NO_POOL"
      };
    }

    const poolAddresses = candidatePools.map((pool) => pool.address);
    const cachedCandles = await this.getCachedCandles({
      tokenAddress,
      poolAddresses,
      timeframe,
      afterTimestamp
    });
    const cacheByPool = groupCandlesByPool(cachedCandles);
    const freshPool = candidatePools.find((pool) =>
      getOhlcvCacheDecision({
        cachedCount: cacheByPool.get(pool.address)?.length || 0,
        freshestUpdatedAt: freshestCandleUpdate(cacheByPool.get(pool.address) || []),
        now,
        ttlMs: OHLCV_TTL_MS[timeframe]
      }).hasFreshCache
    );

    if (freshPool) {
      const candles = cacheByPool.get(freshPool.address) || [];
      return {
        tokenAddress,
        poolAddress: freshPool.address,
        timeframe,
        range,
        candles: candles.map(candleToResponse),
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: false,
        providerStatus: freshPool.address === candidatePools[0]?.address ? "CACHE_HIT" : "CACHE_HIT_FALLBACK_POOL"
      };
    }

    let fallback = selectCachedCandleFallback(candidatePools, cacheByPool);
    if (fallback) {
      return {
        tokenAddress,
        poolAddress: fallback.poolAddress,
        timeframe,
        range,
        candles: fallback.candles.map(candleToResponse),
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: true,
        providerStatus: "CACHE_STALE"
      };
    }

    const relaxedCachedCandles = await this.getCachedCandles({
      tokenAddress,
      poolAddresses,
      timeframe
    });
    fallback = selectCachedCandleFallback(candidatePools, groupCandlesByPool(relaxedCachedCandles));
    if (fallback) {
      return {
        tokenAddress,
        poolAddress: fallback.poolAddress,
        timeframe,
        range,
        candles: fallback.candles.map(candleToResponse),
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: true,
        providerStatus: "CACHE_STALE_RANGE"
      };
    }

    let providerStatus = "CACHE_MISS";
    let providerFailed = false;

    for (const pool of candidatePools.slice(0, OHLCV_PROVIDER_POOL_ATTEMPT_LIMIT)) {
      try {
        const remoteCandles = await this.provider.getPoolOhlcv({
          tokenAddress,
          poolAddress: pool.address,
          timeframe,
          beforeTimestamp: Math.floor(now.getTime() / 1000),
          limit: limit ? Math.min(limit, candleLimit(timeframe, range)) : candleLimit(timeframe, range)
        });

        if (remoteCandles.length === 0) {
          providerStatus = "EMPTY_OHLCV";
          continue;
        }

        providerStatus = pool.address === candidatePools[0]?.address ? "PROVIDER_REFRESHED" : "PROVIDER_REFRESHED_FALLBACK_POOL";
        await this.upsertCandles(remoteCandles);
        const candles = await this.getCachedCandles({
          tokenAddress,
          poolAddresses: [pool.address],
          timeframe,
          afterTimestamp
        });

        return {
          tokenAddress,
          poolAddress: pool.address,
          timeframe,
          range,
          candles: candles.map(candleToResponse),
          source: MARKET_DATA_SOURCE,
          cachedAt: now.toISOString(),
          isStale: false,
          providerStatus
        };
      } catch (error) {
        providerFailed = true;
        providerStatus = error instanceof MarketDataError ? error.code : "PROVIDER_ERROR";
      }
    }

    if (providerFailed) {
      throw new MarketDataError("Market data provider is unavailable and no cached OHLCV data exists", 502, providerStatus);
    }

    return {
      tokenAddress,
      poolAddress: candidatePools[0]?.address || null,
      timeframe,
      range,
      candles: [],
      source: MARKET_DATA_SOURCE,
      cachedAt: now.toISOString(),
      isStale: false,
      providerStatus
    };
  }

  private async getCachedCandles({
    tokenAddress,
    poolAddresses,
    timeframe,
    afterTimestamp
  }: {
    tokenAddress: string;
    poolAddresses: string[];
    timeframe: OhlcvTimeframeParam;
    afterTimestamp?: number;
  }) {
    if (poolAddresses.length === 0) {
      return [];
    }

    const candles = await prisma.marketCandle.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        tokenAddress,
        poolAddress: {
          in: poolAddresses
        },
        timeframe,
        ...(afterTimestamp
          ? {
              timestamp: {
                gte: afterTimestamp
              }
            }
          : {})
      },
      orderBy: {
        timestamp: afterTimestamp ? "asc" : "desc"
      },
      ...(afterTimestamp ? {} : { take: 1000 })
    });

    return afterTimestamp ? candles : candles.reverse();
  }

  async getToken(address: string) {
    const normalizedAddress = assertAddress(address);
    const cached = await prisma.marketToken.findUnique({
      where: {
        chainId_address: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          address: normalizedAddress
        }
      }
    });

    if (cached && !isStale(cached.lastSyncedAt, TOKEN_TTL_MS, this.now())) {
      return cached;
    }

    const remote = await this.provider.getToken(normalizedAddress);
    if (!remote.token) {
      return cached;
    }

    await this.upsertPools(remote.pools);
    return this.upsertToken(remote.token);
  }

  async listTokenPools(address: string) {
    const normalizedAddress = assertAddress(address);
    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: [{ token0Address: normalizedAddress }, { token1Address: normalizedAddress }]
      }
    });

    return pools.sort(comparePoolsForPrimary).map((pool) => ({
      address: pool.address,
      dex: pool.dex,
      version: pool.version,
      token0Address: pool.token0Address,
      token1Address: pool.token1Address,
      token0Symbol: pool.token0Symbol,
      token1Symbol: pool.token1Symbol,
      feeTier: pool.feeTier,
      priceUsd: decimalToString(pool.priceUsd),
      liquidityUsd: decimalToString(pool.liquidityUsd),
      volume24hUsd: decimalToString(pool.volume24hUsd),
      source: pool.source,
      lastSyncedAt: pool.lastSyncedAt?.toISOString() || null
    }));
  }

  async syncDiscoveredPools(discovery: PoolDiscoveryResult) {
    const pools = discovery.foundPools
      .map(discoveredPoolToInternalPool)
      .filter((pool): pool is InternalPool => Boolean(pool));

    await this.upsertPools(pools);
    return pools;
  }

  async getTokenMarketState(address: string, discovery?: PoolDiscoveryResult) {
    const normalizedAddress = assertAddress(address);

    if (discovery?.foundPools.length) {
      await this.syncDiscoveredPools(discovery);
    }

    const [marketToken, pools] = await Promise.all([
      prisma.marketToken.findUnique({
        where: {
          chainId_address: {
            chainId: BASE_MAINNET_MARKET_CHAIN_ID,
            address: normalizedAddress
          }
        }
      }),
      prisma.pool.findMany({
        where: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          OR: [{ token0Address: normalizedAddress }, { token1Address: normalizedAddress }]
        }
      })
    ]);
    const hasFreshMarketData = Boolean(marketToken && !isStale(marketToken.lastSyncedAt, TOKEN_TTL_MS, this.now()));

    return {
      status: getTokenMarketStatus({
        hasMarketToken: Boolean(marketToken),
        poolCount: pools.length,
        hasFreshMarketData
      }),
      hasMarketToken: Boolean(marketToken),
      poolCount: pools.length,
      hasFreshMarketData
    };
  }

  async getTokenTradableMarket(address: string) {
    const normalizedAddress = assertAddress(address);
    try {
      return await getMarketRouteService().getTokenMarkets(normalizedAddress);
    } catch (error) {
      if (error instanceof MarketDataError && error.code === "INVALID_ADDRESS") {
        throw error;
      }

      return null;
    }
  }

  async getCachedTokenTradableMarket(address: string): Promise<TradableMarketResult | null> {
    const normalizedAddress = assertAddress(address);
    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: [{ token0Address: normalizedAddress }, { token1Address: normalizedAddress }]
      },
      orderBy: [{ liquidityUsd: { sort: "desc", nulls: "last" } }, { volume24hUsd: { sort: "desc", nulls: "last" } }]
    });
    const candidates: TradablePoolCandidate[] = pools
      .filter(isUniswapV3Pool)
      .map((pool) => {
        const quoteToken = cachedQuoteTokenForPool(normalizedAddress, pool);
        const hasLiquidity = numeric(decimalToString(pool.liquidityUsd)) !== null && Number(pool.liquidityUsd) > 0;
        const feeTier = pool.feeTier && UNISWAP_V3_FEE_TIERS.some((tier) => tier === pool.feeTier) ? pool.feeTier : 0;
        const tradable = hasLiquidity;

        return {
          poolAddress: pool.address,
          token0Address: pool.token0Address,
          token1Address: pool.token1Address,
          feeTier,
          quoteToken: quoteToken.symbol,
          quoteTokenAddress: quoteToken.address,
          baseTokenAddress: normalizedAddress,
          liquidity: decimalToString(pool.liquidityUsd),
          sqrtPriceX96: null,
          tick: null,
          price: decimalToString(pool.priceUsd),
          exists: true,
          initialized: hasLiquidity,
          tradable,
          status: tradable ? ("TRADABLE" as const) : ("NO_LIQUIDITY" as const),
          errorCode: null
        };
      })
      .sort(cachedCandidateCompare);
    const bestPool = candidates.find((candidate) => candidate.tradable) || null;

    if (candidates.length === 0) {
      return null;
    }

    return {
      chainId: BASE_MAINNET_MARKET_CHAIN_ID,
      tokenAddress: normalizedAddress,
      tokenIn: normalizedAddress,
      tokenOut: normalizeAddress(BASE_USDC_ADDRESS),
      candidates,
      bestPool,
      routes: bestPool
        ? [
            {
              type: "direct",
              tokens: [normalizedAddress, bestPool.quoteTokenAddress],
              pools: [bestPool],
              feeTiers: [bestPool.feeTier],
              poolAddresses: bestPool.poolAddress ? [bestPool.poolAddress] : [],
              tradable: true,
              status: "TRADABLE"
            }
          ]
        : [
            {
              type: "direct",
              tokens: [normalizedAddress, normalizeAddress(BASE_USDC_ADDRESS)],
              pools: [],
              feeTiers: [],
              poolAddresses: [],
              tradable: false,
              status: "NO_LIQUIDITY"
            }
          ],
      bestRoute: bestPool
        ? {
            type: "direct",
            tokens: [normalizedAddress, bestPool.quoteTokenAddress],
            pools: [bestPool],
            feeTiers: [bestPool.feeTier],
            poolAddresses: bestPool.poolAddress ? [bestPool.poolAddress] : [],
            tradable: true,
            status: "TRADABLE"
          }
        : null,
      tradable: Boolean(bestPool),
      errorCode: null
    };
  }

  async listPools({ skip, take }: { skip: number; take: number }) {
    return prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID
      },
      orderBy: [{ volume24hUsd: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      skip,
      take
    });
  }

  async countPools() {
    return prisma.pool.count({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID
      }
    });
  }

  async getPool(address: string) {
    const normalizedAddress = assertAddress(address);
    const cached = await prisma.pool.findUnique({
      where: {
        chainId_address: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          address: normalizedAddress
        }
      }
    });

    if (cached && !isStale(cached.lastSyncedAt, POOL_TTL_MS, this.now())) {
      return cached;
    }

    const remote = await this.provider.getPool(normalizedAddress);
    if (!remote) {
      return cached;
    }

    await this.upsertPools([remote]);
    return prisma.pool.findUnique({
      where: {
        chainId_address: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          address: normalizedAddress
        }
      }
    });
  }

  async syncTokens(addresses: string[]) {
    const normalizedAddresses = addresses.map(assertAddress);
    const remoteTokens = await this.provider.getTokens(normalizedAddresses);
    const saved = [];

    for (const token of remoteTokens) {
      saved.push(await this.upsertToken(token));
    }

    return saved;
  }

  async seedFeaturedExternalTokens(tokens: FeaturedExternalToken[] = FEATURED_BASE_EXTERNAL_TOKENS) {
    const results = [];

    for (const featured of tokens) {
      const address = assertAddress(featured.address);
      try {
        const remote = await this.provider.getToken(address);
        if (remote.token) {
          await this.upsertPools(remote.pools);
          await this.upsertToken(remote.token);
        }
      } catch {
        // Provider failure must not mark a verified Base ERC20 as missing.
      }

      const discoveryStatus = await this.syncExternalAddress(address);
      let tradableMarket: Awaited<ReturnType<MarketDataService["getTokenTradableMarket"]>> | null = null;
      try {
        tradableMarket = await this.getTokenTradableMarket(address);
      } catch (error) {
        if (error instanceof MarketDataError && error.code === "INVALID_ADDRESS") {
          throw error;
        }
      }

      const cached = await prisma.marketToken.findUnique({
        where: {
          chainId_address: {
            chainId: BASE_MAINNET_MARKET_CHAIN_ID,
            address
          }
        }
      });
      const pools = await this.listTokenPools(address);
      const bestPoolAddress = tradableMarket?.bestPool?.poolAddress || pools[0]?.address || null;
      const bestPool = bestPoolAddress ? pools.find((pool) => pool.address === bestPoolAddress) || null : null;

      results.push({
        featured,
        address,
        marketToken: cached,
        discoveryStatus,
        pools,
        bestPool,
        tradableMarket,
        tradable: Boolean(tradableMarket?.tradable),
        route: tradableMarket?.bestRoute || null
      });
    }

    return results;
  }

  private async syncExternalSearch(search: string) {
    const query = search.trim();
    if (!query) {
      return { providerStatus: "SKIPPED", rpcStatus: "SKIPPED", errorCode: null, syncedTokens: 0, syncedPools: 0 };
    }

    if (isAddress(query)) {
      return this.syncExternalAddress(normalizeAddress(query));
    }

    if (!this.provider.searchTokens) {
      return { providerStatus: "UNSUPPORTED", rpcStatus: "SKIPPED", errorCode: null, syncedTokens: 0, syncedPools: 0 };
    }

    try {
      const remote = await this.provider.searchTokens(query);
      await this.upsertPools(remote.pools);
      for (const token of remote.tokens) {
        await this.upsertToken(token);
      }
      return {
        providerStatus: remote.tokens.length > 0 || remote.pools.length > 0 ? "PROVIDER_REFRESHED" : "NO_RESULTS",
        rpcStatus: "SKIPPED",
        errorCode: null,
        syncedTokens: remote.tokens.length,
        syncedPools: remote.pools.length
      };
    } catch {
      return { providerStatus: "PROVIDER_UNAVAILABLE", rpcStatus: "SKIPPED", errorCode: "PROVIDER_UNAVAILABLE", syncedTokens: 0, syncedPools: 0 };
    }
  }

  private async syncExternalAddress(address: string) {
    const cached = await prisma.marketToken.findUnique({
      where: {
        chainId_address: {
          chainId: BASE_MAINNET_MARKET_CHAIN_ID,
          address
        }
      }
    });

    if (cached) {
      return { providerStatus: "CACHE_HIT", rpcStatus: "SKIPPED", errorCode: null, syncedTokens: 0, syncedPools: 0 };
    }

    try {
      const token = await this.getToken(address);
      if (token) {
        return { providerStatus: "PROVIDER_REFRESHED", rpcStatus: "SKIPPED", errorCode: null, syncedTokens: 1, syncedPools: 0 };
      }
    } catch {
      // Fall back to on-chain discovery so valid ERC20s without provider data can still render.
    }

    try {
      const discovery = await getPoolDiscoveryService().discoverTokenPools(address);
      if (!discovery.tokenContract.codePresent || !discovery.tokenContract.symbol || discovery.tokenContract.decimals === null) {
        return {
          providerStatus: "PROVIDER_UNAVAILABLE",
          rpcStatus: discovery.errorCode ? "RPC_UNAVAILABLE" : "NO_RESULTS",
          errorCode: discovery.errorCode,
          syncedTokens: 0,
          syncedPools: 0
        };
      }

      await this.syncDiscoveredPools(discovery);
      await this.upsertToken({
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        address,
        name: sanitizeTokenText(discovery.tokenContract.name || discovery.tokenContract.symbol || "Unknown Token"),
        symbol: sanitizeTokenText(discovery.tokenContract.symbol || "UNKNOWN"),
        decimals: discovery.tokenContract.decimals,
        logoUrl: null,
        priceUsd: null,
        priceChange24h: null,
        volume24hUsd: null,
        liquidityUsd: null,
        marketCapUsd: null,
        fdvUsd: null,
        source: "ONCHAIN",
        lastSyncedAt: this.now()
      });
      return {
        providerStatus: "PROVIDER_UNAVAILABLE",
        rpcStatus: discovery.errorCode ? "RPC_UNAVAILABLE" : "ONCHAIN_REFRESHED",
        errorCode: discovery.errorCode,
        syncedTokens: 1,
        syncedPools: discovery.foundPools.length
      };
    } catch {
      return { providerStatus: "PROVIDER_UNAVAILABLE", rpcStatus: "RPC_UNAVAILABLE", errorCode: "RPC_UNAVAILABLE", syncedTokens: 0, syncedPools: 0 };
    }
  }

  private async upsertToken(token: InternalMarketToken) {
    return prisma.marketToken.upsert({
      where: {
        chainId_address: {
          chainId: token.chainId,
          address: token.address
        }
      },
      create: tokenToPrisma(token),
      update: tokenToPrisma(token)
    });
  }

  private async upsertPools(pools: InternalPool[]) {
    for (const pool of pools) {
      await prisma.pool.upsert({
        where: {
          chainId_address: {
            chainId: pool.chainId,
            address: pool.address
          }
        },
        create: poolToPrisma(pool),
        update: poolToPrisma(pool)
      });
    }
  }

  private async getPrimaryPool(tokenAddress: string) {
    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: [{ token0Address: tokenAddress }, { token1Address: tokenAddress }]
      }
    });

    return [...pools].sort(comparePoolsForPrimary)[0] || null;
  }

  private async getCandlePoolCandidates(tokenAddress: string) {
    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: [{ token0Address: tokenAddress }, { token1Address: tokenAddress }]
      }
    });
    const v3Pools = pools.filter(isUniswapV3Pool).sort(comparePoolsForPrimary);
    const fallbackPools = v3Pools.length > 0 ? v3Pools : pools.sort(comparePoolsForPrimary);

    try {
      const market = await withTimeout(getMarketRouteService().getTokenMarkets(tokenAddress), OHLCV_ROUTE_SELECTION_TIMEOUT_MS);
      const routePoolAddress = market.bestPool?.poolAddress || null;
      if (routePoolAddress) {
        const routePool = fallbackPools.find((pool) => pool.address === routePoolAddress);
        if (routePool) {
          return [routePool, ...fallbackPools.filter((pool) => pool.address !== routePool.address)];
        }
      }
    } catch {
      // Keep Kline rendering independent from temporary route/RPC discovery failures.
    }

    return fallbackPools;
  }

  private async getCachedTradableStates(addresses: string[]) {
    if (addresses.length === 0) {
      return new Map<string, { tradable: boolean; status: "TRADABLE" | "NOT_TRADABLE" | "NO_MARKET"; bestPoolAddress: string | null }>();
    }

    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: addresses.flatMap((address) => [{ token0Address: address }, { token1Address: address }])
      }
    });
    const states = new Map<string, { tradable: boolean; status: "TRADABLE" | "NOT_TRADABLE" | "NO_MARKET"; bestPoolAddress: string | null }>();

    for (const address of addresses) {
      const tokenPools = pools.filter((pool) => pool.token0Address === address || pool.token1Address === address);
      const executablePools = tokenPools
        .filter(isUniswapV3Pool)
        .filter((pool) => numeric(decimalToString(pool.liquidityUsd)) !== null && Number(pool.liquidityUsd) > 0)
        .sort(comparePoolsForPrimary);
      const bestPool = executablePools[0] || null;
      const tradable = Boolean(bestPool);
      states.set(address, {
        tradable,
        status: tradable ? "TRADABLE" : tokenPools.length > 0 ? "NOT_TRADABLE" : "NO_MARKET",
        bestPoolAddress: bestPool?.address || null
      });
    }

    return states;
  }

  private async getRouteTradableStates(addresses: string[]) {
    const states = new Map<string, { tradable: boolean; status: "TRADABLE" | "NOT_TRADABLE" | "NO_MARKET"; bestPoolAddress: string | null }>();

    await Promise.all(
      addresses.map(async (address) => {
        try {
          const market = await getMarketRouteService().getTokenMarkets(address);
          const routeUnavailable = market.errorCode?.startsWith("RPC_");
          states.set(address, {
            tradable: market.tradable,
            status: market.tradable
              ? "TRADABLE"
              : market.candidates.some((candidate) => candidate.exists) || routeUnavailable
                ? "NOT_TRADABLE"
                : "NO_MARKET",
            bestPoolAddress: market.bestPool?.poolAddress || null
          });
        } catch {
          states.set(address, { tradable: false, status: "NOT_TRADABLE", bestPoolAddress: null });
        }
      })
    );

    return states;
  }

  private async upsertCandles(candles: InternalCandle[]) {
    for (const candle of candles) {
      await prisma.marketCandle.upsert({
        where: {
          tokenAddress_poolAddress_chainId_timeframe_timestamp: {
            tokenAddress: candle.tokenAddress,
            poolAddress: candle.poolAddress,
            chainId: candle.chainId,
            timeframe: candle.timeframe,
            timestamp: candle.timestamp
          }
        },
        create: candleToPrisma(candle),
        update: candleToPrisma(candle)
      });
    }
  }
}

type ExploreMarketRow = Awaited<ReturnType<MarketDataService["listExploreTokens"]>>["tokens"][number];

function marketTokenWhere(search: string): Prisma.MarketTokenWhereInput {
  return {
    chainId: BASE_MAINNET_MARKET_CHAIN_ID,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { symbol: { contains: search, mode: "insensitive" } },
            { address: { startsWith: search.toLowerCase() } }
          ]
        }
      : {})
  };
}

function registryTokenWhere(search: string): Prisma.TokenWhereInput {
  return {
    chainId: BASE_MAINNET_MARKET_CHAIN_ID,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { symbol: { contains: search, mode: "insensitive" } },
            { address: { startsWith: search.toLowerCase() } }
          ]
        }
      : {})
  };
}

function compareMarketRows(left: ExploreMarketRow, right: ExploreMarketRow, sort: MarketSortOption) {
  if (sort === "trending") {
    return compareTrendingRows(left, right);
  }

  if (sort === "oldest") {
    return Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.address.localeCompare(right.address);
  }

  if (sort === "name_asc") {
    return left.name.localeCompare(right.name) || left.address.localeCompare(right.address);
  }

  if (sort === "name_desc") {
    return right.name.localeCompare(left.name) || left.address.localeCompare(right.address);
  }

  if (sort === "liquidity") {
    return compareNullableNumber(right.liquidityUsd, left.liquidityUsd) || left.address.localeCompare(right.address);
  }

  if (sort === "price_change_24h") {
    return compareNullableNumber(right.priceChange24h, left.priceChange24h) || left.address.localeCompare(right.address);
  }

  if (sort === "newest") {
    return Date.parse(right.createdAt) - Date.parse(left.createdAt) || left.address.localeCompare(right.address);
  }

  return compareNullableNumber(right.volume24hUsd, left.volume24hUsd) || left.address.localeCompare(right.address);
}

function compareTrendingRows(left: ExploreMarketRow, right: ExploreMarketRow) {
  const leftValid = hasValidMarketData(left);
  const rightValid = hasValidMarketData(right);

  if (leftValid !== rightValid) {
    return leftValid ? -1 : 1;
  }

  return trendingScore(right) - trendingScore(left) || left.address.localeCompare(right.address);
}

function compareNullableNumber(left: string | null, right: string | null) {
  const leftNumber = left === null ? null : Number(left);
  const rightNumber = right === null ? null : Number(right);

  if (leftNumber === null && rightNumber === null) {
    return 0;
  }

  if (leftNumber === null) {
    return 1;
  }

  if (rightNumber === null) {
    return -1;
  }

  return leftNumber - rightNumber;
}

function rankMarketRows(rows: ExploreMarketRow[], type: MarketRankingType) {
  if (type === "new") {
    return [...rows].sort((left, right) => compareMarketRows(left, right, "newest"));
  }

  const marketRows = rows.filter(hasValidMarketData);

  if (type === "volume") {
    return marketRows
      .filter((row) => numeric(row.volume24hUsd) !== null)
      .sort((left, right) => compareNullableNumber(right.volume24hUsd, left.volume24hUsd) || left.address.localeCompare(right.address));
  }

  if (type === "liquidity") {
    return marketRows
      .filter((row) => numeric(row.liquidityUsd) !== null)
      .sort((left, right) => compareNullableNumber(right.liquidityUsd, left.liquidityUsd) || left.address.localeCompare(right.address));
  }

  if (type === "gainers") {
    return marketRows
      .filter(hasRankingLiquidity)
      .filter((row) => numeric(row.priceChange24h) !== null)
      .sort((left, right) => compareNullableNumber(right.priceChange24h, left.priceChange24h) || left.address.localeCompare(right.address));
  }

  if (type === "losers") {
    return marketRows
      .filter(hasRankingLiquidity)
      .filter((row) => numeric(row.priceChange24h) !== null)
      .sort((left, right) => compareNullableNumber(left.priceChange24h, right.priceChange24h) || left.address.localeCompare(right.address));
  }

  return marketRows
    .filter(hasRankingLiquidity)
    .filter((row) => numeric(row.volume24hUsd) !== null || numeric(row.priceChange24h) !== null)
    .sort((left, right) => trendingScore(right) - trendingScore(left) || left.address.localeCompare(right.address));
}

export function rankMarketRowsForTest(rows: ExploreMarketRow[], type: MarketRankingType) {
  return rankMarketRows(rows, type);
}

function hasValidMarketData(row: ExploreMarketRow) {
  const price = numeric(row.priceUsd);
  const volume = numeric(row.volume24hUsd);
  const liquidity = numeric(row.liquidityUsd);
  const change = numeric(row.priceChange24h);

  return (
    row.hasMarketData &&
    isFiniteDecimalOrNull(row.priceUsd) &&
    isFiniteDecimalOrNull(row.volume24hUsd) &&
    isFiniteDecimalOrNull(row.liquidityUsd) &&
    isFiniteDecimalOrNull(row.priceChange24h) &&
    (price === null || price > 0) &&
    (volume === null || volume >= 0) &&
    (liquidity === null || liquidity >= 0) &&
    (change === null || Number.isFinite(change))
  );
}

function hasRankingLiquidity(row: ExploreMarketRow) {
  const liquidity = numeric(row.liquidityUsd);
  return liquidity !== null && liquidity >= RANKING_MIN_LIQUIDITY_USD;
}

function trendingScore(row: ExploreMarketRow) {
  const volume = numeric(row.volume24hUsd) ?? 0;
  const liquidity = numeric(row.liquidityUsd) ?? 0;
  const change = Math.abs(numeric(row.priceChange24h) ?? 0);

  // Current cache is small during MVP validation, so the liquidity floor is deliberately low.
  // It still blocks dust-liquidity rows from ranking on extreme percentage changes alone.
  const liquidityWeight = Math.log10(liquidity + 1);
  const volumeWeight = Math.log10(volume + 1);
  const changeWeight = Math.min(change, 100) / 100;

  return volumeWeight * 0.55 + liquidityWeight * 0.35 + changeWeight * 0.1;
}

function numeric(value: string | null) {
  if (value === null) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isFiniteDecimalOrNull(value: string | null) {
  return value === null || Number.isFinite(Number(value));
}

function decimalToString(value: Prisma.Decimal | null | undefined) {
  return value === null || value === undefined ? null : value.toString();
}

function candleToResponse(candle: {
  poolAddress?: string;
  timestamp: number;
  open: Prisma.Decimal;
  high: Prisma.Decimal;
  low: Prisma.Decimal;
  close: Prisma.Decimal;
  volume: Prisma.Decimal | null;
}) {
  return {
    timestamp: candle.timestamp,
    open: candle.open.toString(),
    high: candle.high.toString(),
    low: candle.low.toString(),
    close: candle.close.toString(),
    volume: decimalToString(candle.volume)
  };
}

export function getMarketDataService() {
  return new MarketDataService();
}

function assertAddress(address: string) {
  if (!isAddress(address)) {
    throw new MarketDataError("address must be a valid Ethereum address", 400, "INVALID_ADDRESS");
  }

  return normalizeAddress(address);
}

function isStale(lastSyncedAt: Date | null, ttlMs: number, now: Date) {
  if (!lastSyncedAt) {
    return true;
  }

  return now.getTime() - lastSyncedAt.getTime() > ttlMs;
}

function tokenToPrisma(token: InternalMarketToken): Prisma.MarketTokenUncheckedCreateInput {
  return {
    chainId: token.chainId,
    address: token.address,
    name: token.name,
    symbol: token.symbol,
    decimals: token.decimals,
    logoUrl: token.logoUrl,
    priceUsd: decimal(token.priceUsd),
    priceChange24h: decimal(token.priceChange24h),
    volume24hUsd: decimal(token.volume24hUsd),
    liquidityUsd: decimal(token.liquidityUsd),
    marketCapUsd: decimal(token.marketCapUsd),
    fdvUsd: decimal(token.fdvUsd),
    source: token.source || MARKET_DATA_SOURCE,
    lastSyncedAt: token.lastSyncedAt
  };
}

function poolToPrisma(pool: InternalPool): Prisma.PoolUncheckedCreateInput {
  return {
    chainId: pool.chainId,
    address: pool.address,
    dex: pool.dex,
    version: pool.version,
    token0Address: pool.token0Address,
    token1Address: pool.token1Address,
    token0Symbol: pool.token0Symbol,
    token1Symbol: pool.token1Symbol,
    feeTier: pool.feeTier,
    priceUsd: decimal(pool.priceUsd),
    liquidityUsd: decimal(pool.liquidityUsd),
    volume24hUsd: decimal(pool.volume24hUsd),
    source: pool.source || MARKET_DATA_SOURCE,
    lastSyncedAt: pool.lastSyncedAt
  };
}

function candleToPrisma(candle: InternalCandle): Prisma.MarketCandleUncheckedCreateInput {
  return {
    chainId: candle.chainId,
    tokenAddress: candle.tokenAddress,
    poolAddress: candle.poolAddress,
    timeframe: candle.timeframe,
    timestamp: candle.timestamp,
    open: decimal(candle.open) as Prisma.Decimal,
    high: decimal(candle.high) as Prisma.Decimal,
    low: decimal(candle.low) as Prisma.Decimal,
    close: decimal(candle.close) as Prisma.Decimal,
    volume: decimal(candle.volume),
    source: candle.source
  };
}

function decimal(value: string | null) {
  return value === null ? null : new Prisma.Decimal(value);
}

function sanitizeTokenText(value: string) {
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) || "Unknown Token";
}

function cachedQuoteTokenForPool(tokenAddress: string, pool: { token0Address: string; token1Address: string }) {
  const otherToken = pool.token0Address === tokenAddress ? pool.token1Address : pool.token0Address;
  const usdc = normalizeAddress(BASE_USDC_ADDRESS);
  const weth = normalizeAddress(BASE_WETH_ADDRESS);

  if (otherToken === usdc) {
    return { symbol: "USDC" as const, address: usdc };
  }

  if (otherToken === weth) {
    return { symbol: "WETH" as const, address: weth };
  }

  return { symbol: "OTHER" as const, address: otherToken };
}

function cachedCandidateCompare(left: TradablePoolCandidate, right: TradablePoolCandidate) {
  return (
    Number(right.tradable) - Number(left.tradable) ||
    cachedQuotePriority(right.quoteToken) - cachedQuotePriority(left.quoteToken) ||
    compareBigIntString(right.liquidity, left.liquidity) ||
    left.feeTier - right.feeTier ||
    String(left.poolAddress || "").localeCompare(String(right.poolAddress || ""))
  );
}

function cachedQuotePriority(quoteToken: string) {
  if (quoteToken === "USDC") {
    return 3;
  }

  if (quoteToken === "WETH") {
    return 2;
  }

  return 1;
}

function comparePoolsForPrimary(left: { liquidityUsd: Prisma.Decimal | null; volume24hUsd: Prisma.Decimal | null; address: string }, right: { liquidityUsd: Prisma.Decimal | null; volume24hUsd: Prisma.Decimal | null; address: string }) {
  return compareDecimalDesc(left.liquidityUsd, right.liquidityUsd) || compareDecimalDesc(left.volume24hUsd, right.volume24hUsd) || left.address.localeCompare(right.address);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timeout: ReturnType<typeof setTimeout> | null = null;

  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error("operation timed out")), timeoutMs);
      })
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function compareDecimalDesc(left: Prisma.Decimal | null, right: Prisma.Decimal | null) {
  const leftNumber = left === null ? null : Number(left.toString());
  const rightNumber = right === null ? null : Number(right.toString());

  if (leftNumber === null && rightNumber === null) {
    return 0;
  }

  if (leftNumber === null) {
    return 1;
  }

  if (rightNumber === null) {
    return -1;
  }

  return rightNumber - leftNumber;
}

function compareBigIntString(left: string | null, right: string | null) {
  const leftValue = parseBigInt(left);
  const rightValue = parseBigInt(right);

  if (leftValue === null && rightValue === null) {
    return 0;
  }

  if (leftValue === null) {
    return 1;
  }

  if (rightValue === null) {
    return -1;
  }

  if (leftValue === rightValue) {
    return 0;
  }

  return leftValue > rightValue ? -1 : 1;
}

function parseBigInt(value: string | null) {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function candleLimit(timeframe: OhlcvTimeframeParam, range: OhlcvRangeParam) {
  return Math.min(Math.ceil(RANGE_SECONDS[range] / TIMEFRAME_SECONDS[timeframe]) + 5, 1000);
}
