export type OhlcvCacheDecision = {
  hasFreshCache: boolean;
  shouldFetchProvider: boolean;
  canFallbackToCache: boolean;
};

export function getOhlcvCacheDecision({
  cachedCount,
  freshestUpdatedAt,
  now,
  ttlMs
}: {
  cachedCount: number;
  freshestUpdatedAt: Date | null;
  now: Date;
  ttlMs: number;
}): OhlcvCacheDecision {
  const hasFreshCache = cachedCount > 0 && freshestUpdatedAt !== null && now.getTime() - freshestUpdatedAt.getTime() <= ttlMs;

  return {
    hasFreshCache,
    shouldFetchProvider: !hasFreshCache,
    canFallbackToCache: cachedCount > 0
  };
}

export function isUniswapV3Pool(pool: { dex: string; version: string | null }) {
  const dex = pool.dex.toLowerCase();
  const version = pool.version?.toLowerCase() || "";

  return dex.includes("uniswap v3") || (dex.includes("uniswap") && version === "v3");
}

export function groupCandlesByPool<T extends { poolAddress: string }>(candles: T[]) {
  const grouped = new Map<string, T[]>();

  for (const candle of candles) {
    grouped.set(candle.poolAddress, [...(grouped.get(candle.poolAddress) || []), candle]);
  }

  return grouped;
}

export function freshestCandleUpdate(candles: Array<{ updatedAt: Date }>) {
  return candles.reduce<Date | null>(
    (freshest, candle) => (!freshest || candle.updatedAt > freshest ? candle.updatedAt : freshest),
    null
  );
}

export function selectCachedCandleFallback<T extends { poolAddress: string; updatedAt: Date }>(
  candidatePools: Array<{ address: string }>,
  cacheByPool: Map<string, T[]>
) {
  for (const pool of candidatePools) {
    const candles = cacheByPool.get(pool.address) || [];
    if (candles.length > 0) {
      return {
        poolAddress: pool.address,
        candles
      };
    }
  }

  return null;
}
