import { isAddress } from "viem";
import { normalizeAddress } from "../tokenValidation";
import { geckoTerminalFetch } from "./geckoFetch";
import {
  BASE_MAINNET_MARKET_CHAIN_ID,
  GECKOTERMINAL_BASE_NETWORK,
  MARKET_DATA_SOURCE,
  MarketDataError,
  type InternalCandle,
  type InternalMarketToken,
  type InternalPool,
  type MarketDataProvider
} from "./types";
import type { OhlcvTimeframeParam } from "./query";

const DEFAULT_TIMEOUT_MS = 8000;
const GECKOTERMINAL_API_BASE = "https://api.geckoterminal.com/api/v2";

type GeckoResource = {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string; type: string } | Array<{ id: string; type: string }> }>;
};

type GeckoResponse = {
  data?: GeckoResource | GeckoResource[];
  included?: GeckoResource[];
};

type GeckoOhlcvResponse = {
  data?: {
    id?: string;
    type?: string;
    attributes?: {
      ohlcv_list?: unknown;
    };
  };
};

export class GeckoTerminalProvider implements MarketDataProvider {
  constructor(
    private readonly fetcher: typeof fetch = geckoTerminalFetch,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS
  ) {}

  async getToken(address: string) {
    const normalizedAddress = assertAddress(address);
    const response = await this.request(
      `/networks/${GECKOTERMINAL_BASE_NETWORK}/tokens/${normalizedAddress}/pools?include=base_token,quote_token,dex`
    );
    const pools = arrayData(response.data).map((pool) => mapPool(pool, response.included || [])).filter(isDefined);
    const includedTokens = (response.included || [])
      .filter((item) => item.type === "token")
      .map(mapToken)
      .filter(isDefined);
    const token = enrichTokenFromPools(
      includedTokens.find((item) => item.address === normalizedAddress) || null,
      pools,
      normalizedAddress,
      response.data
    );

    return {
      token,
      pools
    };
  }

  async getTokens(addresses: string[]) {
    const normalizedAddresses = addresses.map(assertAddress);
    if (normalizedAddresses.length === 0) {
      return [];
    }

    if (normalizedAddresses.length > 30) {
      throw new MarketDataError("Too many token addresses requested", 400, "INVALID_REQUEST");
    }

    const response = await this.request(
      `/networks/${GECKOTERMINAL_BASE_NETWORK}/tokens/multi/${normalizedAddresses.join(",")}`
    );

    return arrayData(response.data).map(mapToken).filter(isDefined);
  }

  async searchTokens(query: string) {
    const search = query.trim();
    if (!search) {
      return { tokens: [], pools: [] };
    }

    if (search.length > 120) {
      throw new MarketDataError("Search query is too long", 400, "INVALID_REQUEST");
    }

    const params = new URLSearchParams({
      query: search,
      network: GECKOTERMINAL_BASE_NETWORK,
      include: "base_token,quote_token,dex",
      page: "1"
    });
    const response = await this.request(`/search/pools?${params.toString()}`);
    const pools = arrayData(response.data).map((pool) => mapPool(pool, response.included || [])).filter(isDefined);
    const tokenByAddress = new Map<string, InternalMarketToken>();

    for (const token of (response.included || []).filter((item) => item.type === "token").map(mapToken).filter(isDefined)) {
      tokenByAddress.set(token.address, token);
    }

    for (const pool of pools) {
      for (const token of [
        tokenByAddress.get(pool.token0Address),
        tokenByAddress.get(pool.token1Address)
      ]) {
        if (token) {
          tokenByAddress.set(token.address, {
            ...token,
            liquidityUsd: token.liquidityUsd || pool.liquidityUsd,
            volume24hUsd: token.volume24hUsd || pool.volume24hUsd
          });
        }
      }
    }

    return {
      tokens: Array.from(tokenByAddress.values()).filter((token) => tokenMatchesSearch(token, search)),
      pools
    };
  }

  async getPool(address: string) {
    const normalizedAddress = assertAddress(address);
    const response = await this.request(
      `/networks/${GECKOTERMINAL_BASE_NETWORK}/pools/${normalizedAddress}?include=base_token,quote_token,dex`
    );
    const pool = singleData(response.data);

    return pool ? mapPool(pool, response.included || []) : null;
  }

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

    const response = (await this.request(
      `/networks/${GECKOTERMINAL_BASE_NETWORK}/pools/${normalizedPoolAddress}/ohlcv/${geckoTimeframe(timeframe).timeframe}?${query.toString()}`
    )) as GeckoOhlcvResponse;
    const ohlcvList = response.data?.attributes?.ohlcv_list;

    if (!Array.isArray(ohlcvList)) {
      return [];
    }

    return ohlcvList
      .map((item) => mapCandle(item, normalizedTokenAddress, normalizedPoolAddress, timeframe))
      .filter(isDefined)
      .sort((left, right) => left.timestamp - right.timestamp)
      .filter((candle, index, candles) => index === 0 || candle.timestamp !== candles[index - 1].timestamp);
  }

  private async request(path: string): Promise<GeckoResponse> {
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

      const body = (await response.json().catch(() => null)) as GeckoResponse | null;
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

function assertAddress(address: string) {
  if (!isAddress(address)) {
    throw new MarketDataError("address must be a valid Ethereum address", 400, "INVALID_ADDRESS");
  }

  return normalizeAddress(address);
}

function mapToken(resource: GeckoResource): InternalMarketToken | null {
  const attributes = resource.attributes || {};
  const address = stringValue(attributes.address);

  if (!address || !isAddress(address)) {
    return null;
  }

  return {
    chainId: BASE_MAINNET_MARKET_CHAIN_ID,
    address: normalizeAddress(address),
    name: stringValue(attributes.name) || "Unknown Token",
    symbol: stringValue(attributes.symbol) || "UNKNOWN",
    decimals: integerValue(attributes.decimals),
    logoUrl: stringValue(attributes.image_url),
    priceUsd: decimalString(attributes.price_usd),
    priceChange24h: decimalString(nestedValue(attributes.price_change_percentage, "h24")),
    volume24hUsd: decimalString(nestedValue(attributes.volume_usd, "h24")),
    liquidityUsd: decimalString(attributes.reserve_in_usd),
    marketCapUsd: decimalString(attributes.market_cap_usd),
    fdvUsd: decimalString(attributes.fdv_usd),
    source: MARKET_DATA_SOURCE,
    lastSyncedAt: new Date()
  };
}

function mapPool(resource: GeckoResource, included: GeckoResource[]): InternalPool | null {
  const attributes = resource.attributes || {};
  const poolAddress = stringValue(attributes.address);

  if (!poolAddress || !isAddress(poolAddress)) {
    return null;
  }

  const baseToken = findRelatedToken(resource, included, "base_token");
  const quoteToken = findRelatedToken(resource, included, "quote_token");
  const dex = findRelatedResource(resource, included, "dex");
  const [token0, token1] = [baseToken, quoteToken].filter(Boolean);

  if (!token0 || !token1) {
    return null;
  }

  return {
    chainId: BASE_MAINNET_MARKET_CHAIN_ID,
    address: normalizeAddress(poolAddress),
    dex: stringValue(dex?.attributes?.name) || "unknown",
    version: inferDexVersion(stringValue(dex?.attributes?.name)),
    token0Address: token0.address,
    token1Address: token1.address,
    token0Symbol: token0.symbol,
    token1Symbol: token1.symbol,
    feeTier: integerValue(attributes.fee_tier),
    priceUsd: decimalString(attributes.base_token_price_usd || attributes.quote_token_price_usd),
    liquidityUsd: decimalString(attributes.reserve_in_usd),
    volume24hUsd: decimalString(nestedValue(attributes.volume_usd, "h24")),
    source: MARKET_DATA_SOURCE,
    lastSyncedAt: new Date()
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

function enrichTokenFromPools(
  token: InternalMarketToken | null,
  pools: InternalPool[],
  tokenAddress: string,
  poolData: GeckoResponse["data"]
) {
  if (!token) {
    return null;
  }

  const bestPool = pools[0];
  const bestPoolResource = arrayData(poolData)[0];
  const attributes = bestPoolResource?.attributes || {};

  return {
    ...token,
    priceUsd: token.priceUsd || decimalString(attributes.token_price_usd) || bestPool?.priceUsd || null,
    priceChange24h: token.priceChange24h || decimalString(nestedValue(attributes.price_change_percentage, "h24")),
    volume24hUsd: token.volume24hUsd || decimalString(nestedValue(attributes.volume_usd, "h24")) || bestPool?.volume24hUsd || null,
    liquidityUsd: token.liquidityUsd || bestPool?.liquidityUsd || null,
    marketCapUsd: token.marketCapUsd || decimalString(attributes.market_cap_usd),
    fdvUsd: token.fdvUsd || decimalString(attributes.fdv_usd),
    address: tokenAddress
  };
}

function tokenMatchesSearch(token: InternalMarketToken, search: string) {
  const normalizedSearch = search.toLowerCase();

  return (
    token.address === normalizedSearch ||
    token.name.toLowerCase().includes(normalizedSearch) ||
    token.symbol.toLowerCase().includes(normalizedSearch)
  );
}

function inferDexVersion(dexName: string | null) {
  const value = dexName?.toLowerCase() || "";

  if (value.includes("v3")) {
    return "v3";
  }

  if (value.includes("v2")) {
    return "v2";
  }

  return null;
}

function findRelatedToken(resource: GeckoResource, included: GeckoResource[], key: string) {
  const related = findRelatedResource(resource, included, key);
  return related ? mapToken(related) : null;
}

function findRelatedResource(resource: GeckoResource, included: GeckoResource[], key: string) {
  const relation = resource.relationships?.[key]?.data;
  const relationId = Array.isArray(relation) ? relation[0]?.id : relation?.id;

  if (!relationId) {
    return null;
  }

  return included.find((item) => item.id === relationId) || null;
}

function arrayData(data: GeckoResponse["data"]) {
  if (!data) {
    return [];
  }

  return Array.isArray(data) ? data : [data];
}

function singleData(data: GeckoResponse["data"]) {
  return Array.isArray(data) ? data[0] : data;
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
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

function nestedValue(value: unknown, key: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  return (value as Record<string, unknown>)[key];
}

function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}
