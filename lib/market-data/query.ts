export const MARKET_SOURCE_FILTERS = ["ALL", "PLATFORM_CREATED", "EXTERNAL", "TRADABLE"] as const;
export const MARKET_SORT_OPTIONS = [
  "trending",
  "newest",
  "oldest",
  "name_asc",
  "name_desc",
  "volume_24h",
  "liquidity",
  "price_change_24h"
] as const;
export const MARKET_RANKING_TYPES = ["trending", "gainers", "losers", "volume", "liquidity", "new"] as const;
export const OHLCV_TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
export const OHLCV_RANGES = ["1H", "4H", "1D", "7D", "30D"] as const;

export type MarketSourceFilter = (typeof MARKET_SOURCE_FILTERS)[number];
export type MarketSortOption = (typeof MARKET_SORT_OPTIONS)[number];
export type MarketRankingType = (typeof MARKET_RANKING_TYPES)[number];
export type OhlcvTimeframeParam = (typeof OHLCV_TIMEFRAMES)[number];
export type OhlcvRangeParam = (typeof OHLCV_RANGES)[number];

export function parseMarketListQuery(searchParams: URLSearchParams) {
  const page = parsePositiveInteger(searchParams.get("page"), 1, "page");
  const limit = parsePositiveInteger(searchParams.get("limit"), 20, "limit");
  const search = (searchParams.get("search") || "").trim();
  const source = parseSource(searchParams.get("source"));
  const sort = parseSort(searchParams.get("sort"));

  if (limit > 100) {
    throw new Error("limit must be between 1 and 100");
  }

  if (search.length > 120) {
    throw new Error("search must be 120 characters or less");
  }

  return {
    page,
    limit,
    search,
    source,
    sort,
    skip: (page - 1) * limit
  };
}

export function parseMarketRankingQuery(searchParams: URLSearchParams) {
  const type = parseRankingType(searchParams.get("type"));
  const page = parsePositiveInteger(searchParams.get("page"), 1, "page");
  const limit = parsePositiveInteger(searchParams.get("limit"), 20, "limit");

  if (limit > 100) {
    throw new Error("limit must be between 1 and 100");
  }

  return {
    type,
    page,
    limit,
    skip: (page - 1) * limit
  };
}

export function parseOhlcvQuery(searchParams: URLSearchParams) {
  const limit = parsePositiveInteger(searchParams.get("limit"), 300, "limit");

  if (limit > 1000) {
    throw new Error("limit must be between 1 and 1000");
  }

  return {
    timeframe: parseOhlcvTimeframe(searchParams.get("timeframe")),
    range: parseOhlcvRange(searchParams.get("range")),
    limit
  };
}

function parseSource(value: string | null): MarketSourceFilter {
  const source = value === "IMPORTED" ? "EXTERNAL" : value || "ALL";

  if (!MARKET_SOURCE_FILTERS.includes(source as MarketSourceFilter)) {
    throw new Error("source must be ALL, PLATFORM_CREATED, EXTERNAL, or TRADABLE");
  }

  return source as MarketSourceFilter;
}

function parseSort(value: string | null): MarketSortOption {
  const sort = value || "trending";

  if (!MARKET_SORT_OPTIONS.includes(sort as MarketSortOption)) {
    throw new Error("sort must be trending, newest, oldest, name_asc, name_desc, volume_24h, liquidity, or price_change_24h");
  }

  return sort as MarketSortOption;
}

function parseRankingType(value: string | null): MarketRankingType {
  const type = value || "trending";

  if (!MARKET_RANKING_TYPES.includes(type as MarketRankingType)) {
    throw new Error("type must be trending, gainers, losers, volume, liquidity, or new");
  }

  return type as MarketRankingType;
}

function parseOhlcvTimeframe(value: string | null): OhlcvTimeframeParam {
  const timeframe = value || "15m";

  if (!OHLCV_TIMEFRAMES.includes(timeframe as OhlcvTimeframeParam)) {
    throw new Error("timeframe must be 1m, 5m, 15m, 1h, 4h, or 1d");
  }

  return timeframe as OhlcvTimeframeParam;
}

function parseOhlcvRange(value: string | null): OhlcvRangeParam {
  const range = value || "1D";

  if (!OHLCV_RANGES.includes(range as OhlcvRangeParam)) {
    throw new Error("range must be 1H, 4H, 1D, 7D, or 30D");
  }

  return range as OhlcvRangeParam;
}

function parsePositiveInteger(value: string | null, fallback: number, field: string) {
  if (value === null || value === "") {
    return fallback;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error(`${field} must be a positive integer`);
  }

  const parsed = Number(value);
  if (parsed < 1) {
    throw new Error(`${field} must be greater than or equal to 1`);
  }

  return parsed;
}
