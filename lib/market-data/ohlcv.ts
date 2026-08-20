import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { geckoTerminalFetch } from "./geckoFetch";
import { BASE_MAINNET_MARKET_CHAIN_ID, GECKOTERMINAL_BASE_NETWORK, MARKET_DATA_SOURCE, MarketDataError, type InternalCandle } from "./types";
import type { OhlcvRangeParam, OhlcvTimeframeParam } from "./query";
import { freshestCandleUpdate, getOhlcvCacheDecision, groupCandlesByPool, isUniswapV3Pool } from "./ohlcvCache";
import { getMarketRouteService, type TradablePoolCandidate } from "./routeSelection";

const BASE_USDC_ADDRESS = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const BASE_WETH_ADDRESS = "0x4200000000000000000000000000000000000006";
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
export const MIN_USABLE_CANDLES = 10;
const OHLCV_PROVIDER_POOL_ATTEMPT_LIMIT = 8;
const OHLCV_PROVIDER_TIMEOUT_MS = 8000;
const GECKOTERMINAL_API_BASE = "https://api.geckoterminal.com/api/v2";

type CandlePoolCandidate = {
  address: string;
  dex: string;
  version: string | null;
  token0Address: string;
  token1Address: string;
  feeTier: number | null;
  liquidity: string | null;
  liquidityUsd: Prisma.Decimal | null;
  volume24hUsd: Prisma.Decimal | null;
  tradable: boolean;
  priority: number;
};

type OhlcvProvider = {
  getPoolOhlcv(input: {
    tokenAddress: string;
    poolAddress: string;
    timeframe: OhlcvTimeframeParam;
    beforeTimestamp?: number;
    limit?: number;
  }): Promise<InternalCandle[]>;
};

type ProviderPoolAttemptResult =
  | {
      ok: true;
      pool: CandlePoolCandidate;
      candles: InternalCandle[];
      providerStatus: string;
      providerFailed: false;
      lastProviderError: null;
    }
  | {
      ok: false;
      providerStatus: string;
      providerFailed: boolean;
      lastProviderError: MarketDataError | null;
    };

export class OhlcvService {
  constructor(
    private readonly provider: OhlcvProvider = new LightweightGeckoOhlcvProvider(geckoTerminalFetch, OHLCV_PROVIDER_TIMEOUT_MS),
    private readonly now = () => new Date()
  ) {}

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
    const startedAt = Date.now();
    const marks: Record<string, number> = {};
    const mark = (label: string) => {
      marks[label] = Date.now() - startedAt;
    };
    const tokenAddress = assertAddress(address);
    const now = this.now();
    const afterTimestamp = Math.floor(now.getTime() / 1000) - RANGE_SECONDS[range];
    const dbCandidatePools = await this.getDbCandlePoolCandidates(tokenAddress);
    mark("dbPoolCandidates");

    if (dbCandidatePools.length === 0) {
      logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, { ...marks, status: "NO_POOL" });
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

    const dbPoolAddresses = dbCandidatePools.map((pool) => pool.address);
    const cachedCandles = await this.getCachedCandles({
      tokenAddress,
      poolAddresses: dbPoolAddresses,
      timeframe,
      afterTimestamp
    });
    mark("cacheQuery");
    const cacheByPool = groupCandlesByPool(cachedCandles);
    const freshFallback = selectFreshCachedCandleFallback({
      candidatePools: dbCandidatePools,
      cacheByPool,
      now,
      ttlMs: OHLCV_TTL_MS[timeframe]
    });
    mark("cacheDecision");

    if (freshFallback) {
      logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, {
        ...marks,
        candles: freshFallback.candles.length,
        pool: freshFallback.poolAddress,
        status: freshFallback.poolAddress === dbCandidatePools[0]?.address ? "CACHE_HIT" : "CACHE_HIT_FALLBACK_POOL"
      });

      return {
        tokenAddress,
        poolAddress: freshFallback.poolAddress,
        timeframe,
        range,
        candles: freshFallback.candles.map(candleToResponse),
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: false,
        providerStatus: freshFallback.poolAddress === dbCandidatePools[0]?.address ? "CACHE_HIT" : "CACHE_HIT_FALLBACK_POOL"
      };
    }

    let fallback = selectUsableCachedCandleFallback(dbCandidatePools, cacheByPool);
    if (fallback) {
      logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, {
        ...marks,
        candles: fallback.candles.length,
        pool: fallback.poolAddress,
        status: "CACHE_STALE"
      });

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

    const candidatePools = await this.getCandlePoolCandidates(tokenAddress, dbCandidatePools);
    mark("routePoolCandidates");
    const poolAddresses = candidatePools.map((pool) => pool.address);
    const providerAttempt = await selectUsableKlinePool({
      provider: this.provider,
      tokenAddress,
      candidatePools,
      timeframe,
      afterTimestamp,
      beforeTimestamp: Math.floor(now.getTime() / 1000),
      limit: limit ? Math.min(limit, candleLimit(timeframe, range)) : candleLimit(timeframe, range)
    });
    mark("provider");

    let providerStatus = providerAttempt.providerStatus;
    let providerFailed = providerAttempt.providerFailed;
    let lastProviderError = providerAttempt.lastProviderError;

    if (providerAttempt.ok) {
      providerStatus = providerAttempt.providerStatus;
      await upsertCandles(providerAttempt.candles);
      const candles = await this.getCachedCandles({
        tokenAddress,
        poolAddresses: [providerAttempt.pool.address],
        timeframe,
        afterTimestamp
      });

      logKlinePoolSelected({
        tokenAddress,
        poolAddress: providerAttempt.pool.address,
        candles: candles.length,
        source: MARKET_DATA_SOURCE
      });
      logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, {
        ...marks,
        candles: candles.length,
        pool: providerAttempt.pool.address,
        status: providerStatus
      });

      return {
        tokenAddress,
        poolAddress: providerAttempt.pool.address,
        timeframe,
        range,
        candles: candles.map(candleToResponse),
        source: MARKET_DATA_SOURCE,
        cachedAt: now.toISOString(),
        isStale: false,
        providerStatus
      };
    }

    const relaxedCachedCandles = await this.getCachedCandles({
      tokenAddress,
      poolAddresses,
      timeframe
    });
    mark("relaxedCache");
    fallback = selectUsableCachedCandleFallback(candidatePools, groupCandlesByPool(relaxedCachedCandles));
    if (fallback) {
      logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, {
        ...marks,
        candles: fallback.candles.length,
        pool: fallback.poolAddress,
        status: providerFailed ? providerStatus : "CACHE_STALE_RANGE"
      });

      return {
        tokenAddress,
        poolAddress: fallback.poolAddress,
        timeframe,
        range,
        candles: fallback.candles.map(candleToResponse),
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: true,
        providerStatus: providerFailed ? providerStatus : "CACHE_STALE_RANGE"
      };
    }

    if (providerFailed) {
      logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, {
        ...marks,
        candles: 0,
        pool: candidatePools[0]?.address || null,
        status: lastProviderError?.code || providerStatus
      });

      return {
        tokenAddress,
        poolAddress: candidatePools[0]?.address || null,
        timeframe,
        range,
        candles: [],
        source: "CACHE",
        cachedAt: now.toISOString(),
        isStale: false,
        providerStatus: lastProviderError?.code || providerStatus
      };
    }

    logTokenViewPerf("ohlcv", tokenAddress, Date.now() - startedAt, {
      ...marks,
      candles: 0,
      pool: candidatePools[0]?.address || null,
      status: providerStatus
    });

    return {
      tokenAddress,
      poolAddress: candidatePools[0]?.address || null,
      timeframe,
      range,
      candles: [],
      source: MARKET_DATA_SOURCE,
      cachedAt: now.toISOString(),
      isStale: false,
      providerStatus: providerStatus === "CACHE_MISS" || providerStatus === "INSUFFICIENT_OHLCV" || providerStatus === "MALFORMED_OHLCV" ? "NO_USABLE_KLINE_POOL" : providerStatus
    };
  }

  private async getDbCandlePoolCandidates(tokenAddress: string) {
    const pools = await prisma.pool.findMany({
      where: {
        chainId: BASE_MAINNET_MARKET_CHAIN_ID,
        OR: [{ token0Address: tokenAddress }, { token1Address: tokenAddress }]
      }
    });

    const candidates = pools
      .filter(isUniswapV3Pool)
      .map((pool) => ({
        address: pool.address.toLowerCase(),
        dex: pool.dex,
        version: pool.version,
        token0Address: pool.token0Address.toLowerCase(),
        token1Address: pool.token1Address.toLowerCase(),
        feeTier: pool.feeTier,
        liquidity: null,
        liquidityUsd: pool.liquidityUsd,
        volume24hUsd: pool.volume24hUsd,
        tradable: false,
        priority: dbPoolPriority(pool)
      }));

    const unique = dedupeCandidatePools(candidates);
    return unique.length > 0 ? unique.sort(compareCandlePoolCandidates) : pools.sort(comparePoolsForPrimary).map(dbFallbackPoolToCandlePool);
  }

  private async getCandlePoolCandidates(tokenAddress: string, dbCandidatePools?: CandlePoolCandidate[]) {
    const pools = dbCandidatePools || (await this.getDbCandlePoolCandidates(tokenAddress));
    const candidates: CandlePoolCandidate[] = [];

    try {
      const route = await getMarketRouteService().getTokenMarkets(tokenAddress);
      if (route.bestPool?.poolAddress) {
        candidates.push(routeCandidateToCandlePool(route.bestPool, 0));
      }

      for (const routePool of route.candidates) {
        if (routePool.poolAddress && routePool.exists) {
          candidates.push(routeCandidateToCandlePool(routePool, routePool.tradable ? 1 : 4));
        }
      }
    } catch {
      // Kline can still use cached/discovered DB pools if route RPC is temporarily unavailable.
    }

    candidates.push(...pools);

    const unique = dedupeCandidatePools(candidates);
    return unique.length > 0 ? unique.sort(compareCandlePoolCandidates) : pools;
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
}

export function getOhlcvService() {
  return new OhlcvService();
}

export async function selectUsableKlinePool({
  provider,
  tokenAddress,
  candidatePools,
  timeframe,
  afterTimestamp,
  beforeTimestamp,
  limit,
  minCandles = MIN_USABLE_CANDLES
}: {
  provider: OhlcvProvider;
  tokenAddress: string;
  candidatePools: CandlePoolCandidate[];
  timeframe: OhlcvTimeframeParam;
  afterTimestamp?: number;
  beforeTimestamp: number;
  limit: number;
  minCandles?: number;
}): Promise<ProviderPoolAttemptResult> {
  let providerStatus = "CACHE_MISS";
  let providerFailed = false;
  let lastProviderError: MarketDataError | null = null;

  for (const pool of candidatePools.slice(0, OHLCV_PROVIDER_POOL_ATTEMPT_LIMIT)) {
    logKlinePoolCandidate({
      tokenAddress,
      pool,
      priority: pool.priority
    });

    try {
      const remoteCandles = await provider.getPoolOhlcv({
        tokenAddress,
        poolAddress: pool.address,
        timeframe,
        beforeTimestamp,
        limit
      });
      const visibleCandles = filterCandlesAfterTimestamp(remoteCandles, afterTimestamp);
      const validation = validateOhlcvCandles(visibleCandles, minCandles);
      logKlineOhlcvResult({
        poolAddress: pool.address,
        timeframe,
        status: "PROVIDER_REQUEST_SUCCESS",
        candles: visibleCandles.length,
        usable: validation.usable,
        reason: validation.reason
      });

      if (!validation.usable) {
        providerStatus = validation.reason;
        continue;
      }

      return {
        ok: true,
        pool,
        candles: visibleCandles,
        providerStatus: pool.address === candidatePools[0]?.address ? "PROVIDER_REFRESHED" : "PROVIDER_REFRESHED_FALLBACK_POOL",
        providerFailed: false,
        lastProviderError: null
      };
    } catch (error) {
      providerFailed = true;
      lastProviderError = error instanceof MarketDataError ? error : new MarketDataError("Market data provider request failed", 502, "PROVIDER_ERROR");
      providerStatus = lastProviderError.code;
      logKlineOhlcvResult({
        poolAddress: pool.address,
        timeframe,
        status: providerStatus,
        candles: 0,
        usable: false,
        reason: providerStatus
      });
    }
  }

  return {
    ok: false,
    providerStatus: providerStatus === "CACHE_MISS" || providerStatus === "INSUFFICIENT_OHLCV" || providerStatus === "MALFORMED_OHLCV" ? "NO_USABLE_KLINE_POOL" : providerStatus,
    providerFailed,
    lastProviderError
  };
}

function assertAddress(address: string) {
  if (!isAddressLike(address)) {
    throw new MarketDataError("address must be a valid Ethereum address", 400, "INVALID_ADDRESS");
  }

  return address.toLowerCase();
}

class LightweightGeckoOhlcvProvider implements OhlcvProvider {
  constructor(
    private readonly fetcher: typeof fetch,
    private readonly timeoutMs: number
  ) {}

  async getPoolOhlcv({
    tokenAddress,
    poolAddress,
    timeframe,
    beforeTimestamp,
    limit = 300
  }: {
    tokenAddress: string;
    poolAddress: string;
    timeframe: OhlcvTimeframeParam;
    beforeTimestamp?: number;
    limit?: number;
  }) {
    const normalizedTokenAddress = assertAddress(tokenAddress);
    const normalizedPoolAddress = assertAddress(poolAddress);
    const query = new URLSearchParams({
      aggregate: String(geckoTimeframe(timeframe).aggregate),
      limit: String(Math.min(Math.max(limit, 1), 1000))
    });

    if (beforeTimestamp && Number.isInteger(beforeTimestamp) && beforeTimestamp > 0) {
      query.set("before_timestamp", String(beforeTimestamp));
    }

    const response = await this.request(
      `/networks/${GECKOTERMINAL_BASE_NETWORK}/pools/${normalizedPoolAddress}/ohlcv/${geckoTimeframe(timeframe).timeframe}?${query.toString()}`
    );
    const ohlcvList = response.data?.attributes?.ohlcv_list;

    if (!Array.isArray(ohlcvList)) {
      return [];
    }

    return ohlcvList
      .map((item) => mapCandle(item, normalizedTokenAddress, normalizedPoolAddress, timeframe))
      .filter((candle): candle is InternalCandle => Boolean(candle))
      .sort((left, right) => left.timestamp - right.timestamp)
      .filter((candle, index, candles) => index === 0 || candle.timestamp !== candles[index - 1].timestamp);
  }

  private async request(path: string): Promise<{ data?: { attributes?: { ohlcv_list?: unknown } } }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetcher(`${GECKOTERMINAL_API_BASE}${path}`, {
        headers: {
          accept: "application/json"
        },
        signal: controller.signal
      });

      if (response.status === 404) {
        return {};
      }

      if (response.status === 429) {
        throw new MarketDataError("Market data provider rate limit exceeded", 429, "PROVIDER_RATE_LIMITED");
      }

      if (!response.ok) {
        throw new MarketDataError("Market data provider request failed", 502, "PROVIDER_ERROR");
      }

      const body = (await response.json().catch(() => null)) as { data?: { attributes?: { ohlcv_list?: unknown } } } | null;
      if (!body || typeof body !== "object") {
        throw new MarketDataError("Market data provider returned malformed data", 502, "INVALID_RESPONSE");
      }

      return body;
    } catch (error) {
      if (error instanceof MarketDataError) {
        throw error;
      }

      if (error instanceof Error && error.name === "AbortError") {
        throw new MarketDataError("Market data provider request timed out", 504, "PROVIDER_TIMEOUT");
      }

      throw new MarketDataError("Market data provider is unavailable", 502, "PROVIDER_UNAVAILABLE");
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function validateOhlcvCandles(candles: InternalCandle[], minCandles = MIN_USABLE_CANDLES) {
  if (candles.length < minCandles) {
    return {
      usable: false,
      reason: "INSUFFICIENT_OHLCV",
      candleCount: candles.length
    };
  }

  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    const timestamp = candle.timestamp;
    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);
    const volume = candle.volume === null ? 0 : Number(candle.volume);

    if (
      !Number.isInteger(timestamp) ||
      timestamp <= 0 ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      !Number.isFinite(volume) ||
      high < low ||
      high < open ||
      high < close ||
      low > open ||
      low > close ||
      (index > 0 && timestamp <= candles[index - 1].timestamp)
    ) {
      return {
        usable: false,
        reason: "MALFORMED_OHLCV",
        candleCount: candles.length
      };
    }
  }

  return {
    usable: true,
    reason: "USABLE_KLINE_POOL",
    candleCount: candles.length
  };
}

function filterCandlesAfterTimestamp(candles: InternalCandle[], afterTimestamp?: number) {
  if (!afterTimestamp) {
    return candles;
  }

  return candles.filter((candle) => candle.timestamp >= afterTimestamp);
}

function selectUsableCachedCandleFallback<T extends { poolAddress: string; updatedAt: Date }>(
  candidatePools: Array<{ address: string }>,
  cacheByPool: Map<string, T[]>
) {
  for (const pool of candidatePools) {
    const candles = cacheByPool.get(pool.address) || [];
    if (validateOhlcvCandles(candles as unknown as InternalCandle[]).usable) {
      return {
        poolAddress: pool.address,
        candles
      };
    }
  }

  return null;
}

function selectFreshCachedCandleFallback<T extends { poolAddress: string; updatedAt: Date }>({
  candidatePools,
  cacheByPool,
  now,
  ttlMs
}: {
  candidatePools: Array<{ address: string }>;
  cacheByPool: Map<string, T[]>;
  now: Date;
  ttlMs: number;
}) {
  for (const pool of candidatePools) {
    const candles = cacheByPool.get(pool.address) || [];
    const decision = getOhlcvCacheDecision({
      cachedCount: validateOhlcvCandles(candles as unknown as InternalCandle[]).usable ? candles.length : 0,
      freshestUpdatedAt: freshestCandleUpdate(candles),
      now,
      ttlMs
    });

    if (decision.hasFreshCache) {
      return {
        poolAddress: pool.address,
        candles
      };
    }
  }

  return null;
}

function logTokenViewPerf(scope: string, address: string, totalMs: number, details: Record<string, unknown>) {
  console.info(`[TOKEN_VIEW_PERF] scope=${scope} address=${address} total=${totalMs}ms details=${JSON.stringify(details)}`);
}

function logKlinePoolCandidate({
  tokenAddress,
  pool,
  priority
}: {
  tokenAddress: string;
  pool: CandlePoolCandidate;
  priority: number;
}) {
  console.info(
    `[KLINE_POOL_CANDIDATE] token=${tokenAddress} pool=${pool.address} dex=${pool.dex} fee=${pool.feeTier ?? "N/A"} priority=${priority}`
  );
}

function logKlineOhlcvResult({
  poolAddress,
  timeframe,
  status,
  candles,
  usable,
  reason
}: {
  poolAddress: string;
  timeframe: OhlcvTimeframeParam;
  status: string;
  candles: number;
  usable: boolean;
  reason: string;
}) {
  console.info(
    `[KLINE_OHLCV_RESULT] network=${GECKOTERMINAL_BASE_NETWORK} pool=${poolAddress} timeframe=${timeframe} status=${status} candles=${candles} usable=${usable} reason=${reason}`
  );
}

function logKlinePoolSelected({
  tokenAddress,
  poolAddress,
  candles,
  source
}: {
  tokenAddress: string;
  poolAddress: string;
  candles: number;
  source: string;
}) {
  console.info(`[KLINE_POOL_SELECTED] token=${tokenAddress} pool=${poolAddress} candles=${candles} source=${source}`);
}

function geckoTimeframe(timeframe: OhlcvTimeframeParam) {
  if (timeframe.endsWith("m")) {
    return {
      timeframe: "minute",
      aggregate: Number(timeframe.replace("m", ""))
    };
  }

  if (timeframe.endsWith("h")) {
    return {
      timeframe: "hour",
      aggregate: Number(timeframe.replace("h", ""))
    };
  }

  return {
    timeframe: "day",
    aggregate: 1
  };
}

function mapCandle(
  item: unknown,
  tokenAddress: string,
  poolAddress: string,
  timeframe: OhlcvTimeframeParam
): InternalCandle | null {
  if (!Array.isArray(item) || item.length < 5) {
    return null;
  }

  const [timestampRaw, openRaw, highRaw, lowRaw, closeRaw, volumeRaw] = item;
  const timestamp = integerValue(timestampRaw);
  const open = positiveDecimalString(openRaw);
  const high = positiveDecimalString(highRaw);
  const low = positiveDecimalString(lowRaw);
  const close = positiveDecimalString(closeRaw);
  const volume = nullableNonNegativeDecimalString(volumeRaw);

  if (timestamp === null || timestamp <= 0 || !open || !high || !low || !close) {
    return null;
  }

  const openNumber = Number(open);
  const highNumber = Number(high);
  const lowNumber = Number(low);
  const closeNumber = Number(close);

  if (
    highNumber < lowNumber ||
    highNumber < openNumber ||
    highNumber < closeNumber ||
    lowNumber > openNumber ||
    lowNumber > closeNumber
  ) {
    return null;
  }

  return {
    tokenAddress,
    poolAddress,
    chainId: BASE_MAINNET_MARKET_CHAIN_ID,
    timeframe,
    timestamp,
    open,
    high,
    low,
    close,
    volume,
    source: MARKET_DATA_SOURCE
  };
}

function isAddressLike(value: string) {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function integerValue(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }

  if (typeof value === "string" && /^\d+$/.test(value)) {
    return Number(value);
  }

  return null;
}

function decimalString(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === "string" && value.trim() && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    return value.trim();
  }

  return null;
}

function positiveDecimalString(value: unknown) {
  const parsed = decimalString(value);
  return parsed && Number(parsed) > 0 ? parsed : null;
}

function nullableNonNegativeDecimalString(value: unknown) {
  if (value === undefined || value === null) {
    return null;
  }

  const parsed = decimalString(value);
  return parsed && Number(parsed) >= 0 ? parsed : null;
}

function candleToResponse(candle: {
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
    volume: candle.volume === null || candle.volume === undefined ? null : candle.volume.toString()
  };
}

async function upsertCandles(candles: Array<{
  tokenAddress: string;
  poolAddress: string;
  chainId: number;
  timeframe: string;
  timestamp: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
  source: string;
}>) {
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

function candleToPrisma(candle: {
  tokenAddress: string;
  poolAddress: string;
  chainId: number;
  timeframe: string;
  timestamp: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
  source: string;
}): Prisma.MarketCandleUncheckedCreateInput {
  return {
    chainId: candle.chainId,
    tokenAddress: candle.tokenAddress,
    poolAddress: candle.poolAddress,
    timeframe: candle.timeframe,
    timestamp: candle.timestamp,
    open: new Prisma.Decimal(candle.open),
    high: new Prisma.Decimal(candle.high),
    low: new Prisma.Decimal(candle.low),
    close: new Prisma.Decimal(candle.close),
    volume: candle.volume === null ? null : new Prisma.Decimal(candle.volume),
    source: candle.source
  };
}

function routeCandidateToCandlePool(pool: TradablePoolCandidate, priority: number): CandlePoolCandidate {
  return {
    address: assertAddress(pool.poolAddress || ""),
    dex: "Uniswap V3",
    version: "v3",
    token0Address: assertAddress(pool.token0Address || ""),
    token1Address: assertAddress(pool.token1Address || ""),
    feeTier: pool.feeTier,
    liquidity: pool.liquidity,
    liquidityUsd: null,
    volume24hUsd: null,
    tradable: pool.tradable,
    priority
  };
}

function dbFallbackPoolToCandlePool(pool: {
  address: string;
  dex: string;
  version: string | null;
  token0Address: string;
  token1Address: string;
  feeTier: number | null;
  liquidityUsd: Prisma.Decimal | null;
  volume24hUsd: Prisma.Decimal | null;
}): CandlePoolCandidate {
  return {
    address: pool.address.toLowerCase(),
    dex: pool.dex,
    version: pool.version,
    token0Address: pool.token0Address.toLowerCase(),
    token1Address: pool.token1Address.toLowerCase(),
    feeTier: pool.feeTier,
    liquidity: null,
    liquidityUsd: pool.liquidityUsd,
    volume24hUsd: pool.volume24hUsd,
    tradable: false,
    priority: 5
  };
}

function dedupeCandidatePools(candidates: CandlePoolCandidate[]) {
  const unique = new Map<string, CandlePoolCandidate>();

  for (const candidate of candidates) {
    if (!isAddressLike(candidate.address) || !isAddressLike(candidate.token0Address) || !isAddressLike(candidate.token1Address)) {
      continue;
    }

    const existing = unique.get(candidate.address);
    if (!existing || compareCandlePoolCandidates(candidate, existing) < 0) {
      unique.set(candidate.address, candidate);
    }
  }

  return Array.from(unique.values());
}

function dbPoolPriority(pool: { token0Address: string; token1Address: string; liquidityUsd: Prisma.Decimal | null; volume24hUsd: Prisma.Decimal | null }) {
  if (pool.liquidityUsd || pool.volume24hUsd) {
    return 2;
  }

  const token0 = pool.token0Address.toLowerCase();
  const token1 = pool.token1Address.toLowerCase();
  if (token0 === BASE_USDC_ADDRESS || token1 === BASE_USDC_ADDRESS) {
    return 3;
  }

  if (token0 === BASE_WETH_ADDRESS || token1 === BASE_WETH_ADDRESS) {
    return 4;
  }

  return 5;
}

function compareCandlePoolCandidates(left: CandlePoolCandidate, right: CandlePoolCandidate) {
  return (
    left.priority - right.priority ||
    Number(right.tradable) - Number(left.tradable) ||
    compareBigIntStringDesc(left.liquidity, right.liquidity) ||
    quoteTokenPriority(right) - quoteTokenPriority(left) ||
    compareDecimalDesc(left.liquidityUsd, right.liquidityUsd) ||
    compareDecimalDesc(left.volume24hUsd, right.volume24hUsd) ||
    feePriority(left.feeTier) - feePriority(right.feeTier) ||
    left.address.localeCompare(right.address)
  );
}

function comparePoolsForPrimary(
  left: { liquidityUsd: Prisma.Decimal | null; volume24hUsd: Prisma.Decimal | null; token0Address: string; token1Address: string; feeTier: number | null; address: string },
  right: { liquidityUsd: Prisma.Decimal | null; volume24hUsd: Prisma.Decimal | null; token0Address: string; token1Address: string; feeTier: number | null; address: string }
) {
  return quoteTokenPriority(right) - quoteTokenPriority(left) || compareDecimalDesc(left.liquidityUsd, right.liquidityUsd) || compareDecimalDesc(left.volume24hUsd, right.volume24hUsd) || feePriority(left.feeTier) - feePriority(right.feeTier) || left.address.localeCompare(right.address);
}

function quoteTokenPriority(pool: { token0Address: string; token1Address: string }) {
  const token0 = pool.token0Address.toLowerCase();
  const token1 = pool.token1Address.toLowerCase();

  if (token0 === BASE_USDC_ADDRESS || token1 === BASE_USDC_ADDRESS) {
    return 3;
  }

  if (token0 === BASE_WETH_ADDRESS || token1 === BASE_WETH_ADDRESS) {
    return 2;
  }

  return 1;
}

function feePriority(feeTier: number | null) {
  if (feeTier === 500) {
    return 0;
  }

  if (feeTier === 3000) {
    return 1;
  }

  if (feeTier === 100) {
    return 2;
  }

  if (feeTier === 10000) {
    return 3;
  }

  return 4;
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

function compareBigIntStringDesc(left: string | null, right: string | null) {
  const leftValue = parseBigInt(left);
  const rightValue = parseBigInt(right);

  if (leftValue === rightValue) {
    return 0;
  }

  return rightValue > leftValue ? 1 : -1;
}

function parseBigInt(value: string | null) {
  if (!value || !/^\d+$/.test(value)) {
    return 0n;
  }

  return BigInt(value);
}

function candleLimit(timeframe: OhlcvTimeframeParam, range: OhlcvRangeParam) {
  return Math.min(Math.ceil(RANGE_SECONDS[range] / TIMEFRAME_SECONDS[timeframe]) + 5, 1000);
}
