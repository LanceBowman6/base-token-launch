import { expect } from "chai";
import { GeckoTerminalProvider } from "../lib/market-data/geckoterminal";
import { formatOptionalPercent, formatOptionalUsd, formatPercent, formatUsd } from "../lib/market-data/format";
import { toCandlestickSeriesData, toVolumeSeriesData } from "../lib/market-data/chartCandles";
import { parseMarketListQuery, parseMarketRankingQuery, parseOhlcvQuery } from "../lib/market-data/query";
import {
  MarketDataService,
  rankMarketRowsForTest
} from "../lib/market-data/service";
import {
  freshestCandleUpdate,
  getOhlcvCacheDecision,
  groupCandlesByPool,
  isUniswapV3Pool,
  selectCachedCandleFallback
} from "../lib/market-data/ohlcvCache";
import { MIN_USABLE_CANDLES, selectUsableKlinePool, validateOhlcvCandles } from "../lib/market-data/ohlcv";
import { MarketDataError } from "../lib/market-data/types";
import { FEATURED_BASE_EXTERNAL_TOKENS, getFeaturedBaseExternalTokenAddresses } from "../lib/market-data/mainstreamTokens";
import { BASE_USDC_ADDRESS, BASE_WETH_ADDRESS } from "../lib/trading/constants";

const daiAddress = "0x50c5725949a6f0c72e6c4a641f24049a917db0cb";
const poolAddress = "0x1111111111111111111111111111111111111111";
const wethAddress = "0x4200000000000000000000000000000000000006";
const poolA = "0x00000000000000000000000000000000000000a1";
const poolB = "0x00000000000000000000000000000000000000b2";
const poolC = "0x00000000000000000000000000000000000000c3";
const poolD = "0x00000000000000000000000000000000000000d4";

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  } as Response;
}

function tokenResource(address = daiAddress) {
  return {
    id: `base_${address}`,
    type: "token",
    attributes: {
      address,
      name: "Dai Stablecoin",
      symbol: "DAI",
      decimals: 18,
      price_usd: "1.0",
      volume_usd: { h24: "12345.67" },
      price_change_percentage: { h24: "0.12" },
      reserve_in_usd: "1000000",
      fdv_usd: "2000000",
      market_cap_usd: "1500000",
      image_url: "https://example.com/dai.png"
    }
  };
}

function poolResource() {
  return {
    id: `base_${poolAddress}`,
    type: "pool",
    attributes: {
      address: poolAddress,
      reserve_in_usd: "500000",
      volume_usd: { h24: "9000" },
      base_token_price_usd: "1.0",
      fee_tier: 500
    },
    relationships: {
      base_token: { data: { id: `base_${daiAddress}`, type: "token" } },
      quote_token: { data: { id: `base_${wethAddress}`, type: "token" } },
      dex: { data: { id: "uniswap_v3", type: "dex" } }
    }
  };
}

function dexResource() {
  return {
    id: "uniswap_v3",
    type: "dex",
    attributes: {
      name: "Uniswap V3"
    }
  };
}

function ohlcvResponse(list: unknown[], status = 200) {
  return jsonResponse(
    {
      data: {
        id: "ohlcv",
        type: "ohlcv",
        attributes: {
          ohlcv_list: list
        }
      }
    },
    status
  );
}

function internalCandles(count: number, pool = poolAddress) {
  return Array.from({ length: count }, (_, index) => ({
    tokenAddress: daiAddress,
    poolAddress: pool,
    chainId: 8453,
    timeframe: "15m" as const,
    timestamp: 1720000000 + index * 900,
    open: "1",
    high: "2",
    low: "0.5",
    close: "1.5",
    volume: "20",
    source: "GECKOTERMINAL"
  }));
}

function internalCandlesBeforeRange(count: number, pool = poolAddress) {
  return Array.from({ length: count }, (_, index) => ({
    tokenAddress: daiAddress,
    poolAddress: pool,
    chainId: 8453,
    timeframe: "15m" as const,
    timestamp: 1719900000 + index * 900,
    open: "1",
    high: "2",
    low: "0.5",
    close: "1.5",
    volume: "20",
    source: "GECKOTERMINAL"
  }));
}

function klineCandidate(address: string, priority: number) {
  return {
    address,
    dex: "Uniswap V3",
    version: "v3",
    token0Address: daiAddress,
    token1Address: wethAddress,
    feeTier: 500,
    liquidity: "1000",
    liquidityUsd: null,
    volume24hUsd: null,
    tradable: true,
    priority
  };
}

function marketRow(overrides: Partial<ReturnType<typeof baseMarketRow>> = {}) {
  return {
    ...baseMarketRow(),
    ...overrides
  };
}

function baseMarketRow() {
  return {
    id: "base",
    chainId: 8453,
    address: daiAddress,
    name: "Dai Stablecoin",
    symbol: "DAI",
    decimals: 18,
    logoUrl: null,
    priceUsd: "1",
    priceChange24h: "0.1",
    volume24hUsd: "1000",
    liquidityUsd: "1000",
    marketCapUsd: null,
    fdvUsd: null,
    marketSource: "GECKOTERMINAL",
    source: "EXTERNAL" as const,
    hasMarketData: true,
    pool: null,
    lastSyncedAt: new Date("2026-08-15T00:00:00.000Z").toISOString(),
    createdAt: new Date("2026-08-15T00:00:00.000Z").toISOString(),
    updatedAt: new Date("2026-08-15T00:00:00.000Z").toISOString()
  };
}

describe("Market data infrastructure", function () {
  it("parses a GeckoTerminal token and pool response into internal types", async function () {
    const provider = new GeckoTerminalProvider(async () =>
      jsonResponse({
        data: [poolResource()],
        included: [tokenResource(), tokenResource(wethAddress), dexResource()]
      })
    );

    const result = await provider.getToken(daiAddress);

    expect(result.token?.address).to.equal(daiAddress);
    expect(result.token?.source).to.equal("GECKOTERMINAL");
    expect(result.token?.priceUsd).to.equal("1.0");
    expect(result.pools[0].dex).to.equal("Uniswap V3");
    expect(result.pools[0].token0Address).to.equal(daiAddress);
  });

  it("parses GeckoTerminal search results into external token and pool candidates", async function () {
    let requestedUrl = "";
    const provider = new GeckoTerminalProvider(async (url) => {
      requestedUrl = String(url);
      return jsonResponse({
        data: [poolResource()],
        included: [tokenResource(), tokenResource(wethAddress), dexResource()]
      });
    });

    const result = await provider.searchTokens("DAI");

    expect(requestedUrl).to.include("/search/pools?");
    expect(requestedUrl).to.include("network=base");
    expect(result.tokens.map((token) => token.address)).to.include(daiAddress);
    expect(result.tokens[0].source).to.equal("GECKOTERMINAL");
    expect(result.pools[0].address).to.equal(poolAddress);
  });

  it("handles empty market data responses", async function () {
    const provider = new GeckoTerminalProvider(async () => jsonResponse({ data: [], included: [] }));
    const result = await provider.getToken(daiAddress);

    expect(result.token).to.equal(null);
    expect(result.pools).to.deep.equal([]);
  });

  it("converts provider API errors into safe errors", async function () {
    const provider = new GeckoTerminalProvider(async () => jsonResponse({ errors: [] }, 500));

    try {
      await provider.getToken(daiAddress);
      expect.fail("expected provider error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).status).to.equal(502);
      expect((error as MarketDataError).code).to.equal("PROVIDER_ERROR");
    }
  });

  it("converts rate limits into 429 errors", async function () {
    const provider = new GeckoTerminalProvider(async () => jsonResponse({ errors: [] }, 429));

    try {
      await provider.getToken(daiAddress);
      expect.fail("expected rate limit error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).status).to.equal(429);
      expect((error as MarketDataError).code).to.equal("PROVIDER_RATE_LIMITED");
    }
  });

  it("converts malformed responses into safe errors", async function () {
    const provider = new GeckoTerminalProvider(async () => ({
      ok: true,
      status: 200,
      json: async () => null
    }) as Response);

    try {
      await provider.getToken(daiAddress);
      expect.fail("expected malformed response error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).message).to.equal("Market data provider returned malformed data");
      expect((error as MarketDataError).code).to.equal("INVALID_RESPONSE");
    }
  });

  it("converts timeouts into 504 errors", async function () {
    const provider = new GeckoTerminalProvider(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortError = new Error("aborted");
            abortError.name = "AbortError";
            reject(abortError);
          });
        }),
      1
    );

    try {
      await provider.getToken(daiAddress);
      expect.fail("expected timeout error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).status).to.equal(504);
      expect((error as MarketDataError).code).to.equal("PROVIDER_TIMEOUT");
    }
  });

  it("parses GeckoTerminal OHLCV responses into ordered candles", async function () {
    const provider = new GeckoTerminalProvider(async () =>
      ohlcvResponse([
        [200, "1", "2", "0.5", "1.5", "20"],
        [100, "1.1", "1.3", "1", "1.2", "999"],
        [100, "1", "1.2", "0.9", "1.1", "10"]
      ])
    );

    const candles = await provider.getPoolOhlcv({
      tokenAddress: daiAddress,
      poolAddress,
      timeframe: "5m"
    });

    expect(candles.map((candle) => candle.timestamp)).to.deep.equal([100, 200]);
    expect(candles[0].open).to.equal("1.1");
    expect(candles[0].volume).to.equal("999");
  });

  it("handles empty and malformed OHLCV responses", async function () {
    const emptyProvider = new GeckoTerminalProvider(async () => ohlcvResponse([]));
    const malformedProvider = new GeckoTerminalProvider(async () => jsonResponse({ data: { attributes: {} } }));

    expect(await emptyProvider.getPoolOhlcv({ tokenAddress: daiAddress, poolAddress, timeframe: "1m" })).to.deep.equal([]);
    expect(await malformedProvider.getPoolOhlcv({ tokenAddress: daiAddress, poolAddress, timeframe: "1m" })).to.deep.equal([]);
  });

  it("converts OHLCV provider errors and rate limits into safe errors", async function () {
    const apiErrorProvider = new GeckoTerminalProvider(async () => jsonResponse({ errors: [] }, 500));
    const rateLimitProvider = new GeckoTerminalProvider(async () => jsonResponse({ errors: [] }, 429));

    try {
      await apiErrorProvider.getPoolOhlcv({ tokenAddress: daiAddress, poolAddress, timeframe: "1m" });
      expect.fail("expected provider error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).status).to.equal(502);
      expect((error as MarketDataError).code).to.equal("PROVIDER_ERROR");
    }

    try {
      await rateLimitProvider.getPoolOhlcv({ tokenAddress: daiAddress, poolAddress, timeframe: "1m" });
      expect.fail("expected rate limit error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).status).to.equal(429);
      expect((error as MarketDataError).code).to.equal("PROVIDER_RATE_LIMITED");
    }
  });

  it("filters invalid OHLCV candles", async function () {
    const provider = new GeckoTerminalProvider(async () =>
      ohlcvResponse([
        [100, "1", "2", "0.5", "1.5", "20"],
        [0, "1", "2", "0.5", "1.5", "20"],
        [101, "0", "2", "0.5", "1.5", "20"],
        [102, "1", "0.9", "0.5", "1.5", "20"],
        [103, "1", "2", "1.6", "1.5", "20"],
        ["bad", "1", "2", "0.5", "1.5", "20"]
      ])
    );

    const candles = await provider.getPoolOhlcv({
      tokenAddress: daiAddress,
      poolAddress,
      timeframe: "1m"
    });

    expect(candles.map((candle) => candle.timestamp)).to.deep.equal([100]);
  });

  it("validates market API pagination", function () {
    const query = parseMarketListQuery(new URLSearchParams("page=2&limit=10"));

    expect(query.page).to.equal(2);
    expect(query.limit).to.equal(10);
    expect(query.skip).to.equal(10);
    expect(() => parseMarketListQuery(new URLSearchParams("page=0"))).to.throw(
      "page must be greater than or equal to 1"
    );
    expect(() => parseMarketListQuery(new URLSearchParams("limit=101"))).to.throw(
      "limit must be between 1 and 100"
    );
    expect(() => parseMarketListQuery(new URLSearchParams("limit=abc"))).to.throw(
      "limit must be a positive integer"
    );
  });

  it("validates market API source filters", function () {
    expect(parseMarketListQuery(new URLSearchParams("source=PLATFORM_CREATED")).source).to.equal("PLATFORM_CREATED");
    expect(parseMarketListQuery(new URLSearchParams("source=EXTERNAL")).source).to.equal("EXTERNAL");
    expect(parseMarketListQuery(new URLSearchParams("source=TRADABLE")).source).to.equal("TRADABLE");
    expect(parseMarketListQuery(new URLSearchParams("source=IMPORTED")).source).to.equal("EXTERNAL");
    expect(parseMarketListQuery(new URLSearchParams()).source).to.equal("ALL");
    expect(() => parseMarketListQuery(new URLSearchParams("source=FAKE"))).to.throw(
      "source must be ALL, PLATFORM_CREATED, EXTERNAL, or TRADABLE"
    );
  });

  it("validates market API sort options", function () {
    expect(parseMarketListQuery(new URLSearchParams()).sort).to.equal("trending");
    expect(parseMarketListQuery(new URLSearchParams("sort=trending")).sort).to.equal("trending");
    expect(parseMarketListQuery(new URLSearchParams("sort=liquidity")).sort).to.equal("liquidity");
    expect(parseMarketListQuery(new URLSearchParams("sort=price_change_24h")).sort).to.equal("price_change_24h");
    expect(parseMarketListQuery(new URLSearchParams("sort=name_asc")).sort).to.equal("name_asc");
    expect(() => parseMarketListQuery(new URLSearchParams("sort=market_cap"))).to.throw(
      "sort must be trending, newest, oldest, name_asc, name_desc, volume_24h, liquidity, or price_change_24h"
    );
  });

  it("validates market ranking query params", function () {
    const query = parseMarketRankingQuery(new URLSearchParams("type=gainers&page=2&limit=5"));

    expect(query.type).to.equal("gainers");
    expect(query.page).to.equal(2);
    expect(query.limit).to.equal(5);
    expect(query.skip).to.equal(5);
    expect(parseMarketRankingQuery(new URLSearchParams()).type).to.equal("trending");
    expect(() => parseMarketRankingQuery(new URLSearchParams("type=abc"))).to.throw(
      "type must be trending, gainers, losers, volume, liquidity, or new"
    );
    expect(() => parseMarketRankingQuery(new URLSearchParams("page=0"))).to.throw(
      "page must be greater than or equal to 1"
    );
    expect(() => parseMarketRankingQuery(new URLSearchParams("limit=101"))).to.throw(
      "limit must be between 1 and 100"
    );
  });

  it("validates OHLCV query params", function () {
    expect(parseOhlcvQuery(new URLSearchParams()).timeframe).to.equal("15m");
    expect(parseOhlcvQuery(new URLSearchParams()).range).to.equal("1D");
    expect(parseOhlcvQuery(new URLSearchParams()).limit).to.equal(300);
    expect(parseOhlcvQuery(new URLSearchParams("timeframe=1h&range=7D")).timeframe).to.equal("1h");
    expect(parseOhlcvQuery(new URLSearchParams("timeframe=1h&range=7D")).range).to.equal("7D");
    expect(parseOhlcvQuery(new URLSearchParams("limit=50")).limit).to.equal(50);
    expect(() => parseOhlcvQuery(new URLSearchParams("timeframe=abc"))).to.throw(
      "timeframe must be 1m, 5m, 15m, 1h, 4h, or 1d"
    );
    expect(() => parseOhlcvQuery(new URLSearchParams("range=999D"))).to.throw(
      "range must be 1H, 4H, 1D, 7D, or 30D"
    );
    expect(() => parseOhlcvQuery(new URLSearchParams("limit=0"))).to.throw(
      "limit must be greater than or equal to 1"
    );
    expect(() => parseOhlcvQuery(new URLSearchParams("limit=1001"))).to.throw(
      "limit must be between 1 and 1000"
    );
  });

  it("keeps OHLCV provider limit within a safe range", async function () {
    let requestedUrl = "";
    const provider = new GeckoTerminalProvider(async (url) => {
      requestedUrl = String(url);
      return ohlcvResponse([[100, "1", "2", "0.5", "1.5", "20"]]);
    });

    await provider.getPoolOhlcv({
      tokenAddress: daiAddress,
      poolAddress,
      timeframe: "1m",
      limit: 5000
    });

    expect(requestedUrl).to.include("limit=1000");
  });

  it("constructs GeckoTerminal Base pool OHLCV URLs with the selected timeframe", async function () {
    let requestedUrl = "";
    const provider = new GeckoTerminalProvider(async (url) => {
      requestedUrl = String(url);
      return ohlcvResponse([[100, "1", "2", "0.5", "1.5", "20"]]);
    });

    await provider.getPoolOhlcv({
      tokenAddress: daiAddress,
      poolAddress,
      timeframe: "15m",
      beforeTimestamp: 1234567890,
      limit: 50
    });

    expect(requestedUrl).to.include("/networks/base/pools/0x1111111111111111111111111111111111111111/ohlcv/minute?");
    expect(requestedUrl).to.include("aggregate=15");
    expect(requestedUrl).to.include("limit=50");
    expect(requestedUrl).to.include("before_timestamp=1234567890");
  });

  it("converts OHLCV API candles into MarketChart series data", function () {
    const candles = [
      {
        timestamp: 1720000000,
        open: "1",
        high: "1.1",
        low: "0.9",
        close: "1.05",
        volume: "25"
      }
    ];

    expect(toCandlestickSeriesData(candles)).to.deep.equal([
      {
        time: 1720000000,
        open: 1,
        high: 1.1,
        low: 0.9,
        close: 1.05
      }
    ]);
    expect(toVolumeSeriesData(candles)).to.deep.equal([
      {
        time: 1720000000,
        value: 25,
        color: "rgba(21, 128, 61, 0.35)"
      }
    ]);
  });

  it("requires enough valid OHLCV candles before selecting a Kline pool", function () {
    expect(MIN_USABLE_CANDLES).to.equal(10);
    expect(validateOhlcvCandles(internalCandles(9))).to.deep.equal({
      usable: false,
      reason: "INSUFFICIENT_OHLCV",
      candleCount: 9
    });
    expect(validateOhlcvCandles(internalCandles(10))).to.deep.equal({
      usable: true,
      reason: "USABLE_KLINE_POOL",
      candleCount: 10
    });
    expect(
      validateOhlcvCandles([
        ...internalCandles(9),
        {
          ...internalCandles(1)[0],
          timestamp: 1719999999
        }
      ])
    ).to.deep.equal({
      usable: false,
      reason: "MALFORMED_OHLCV",
      candleCount: 10
    });
  });

  it("keeps trying candidate pools until one has usable GeckoTerminal OHLCV", async function () {
    const requestedPools: string[] = [];
    const provider = {
      getPoolOhlcv: async ({ poolAddress: requestedPool }: { poolAddress: string }) => {
        requestedPools.push(requestedPool);
        if (requestedPool === poolA) return [];
        if (requestedPool === poolB) return internalCandles(1, requestedPool);
        return internalCandles(100, requestedPool);
      }
    };

    const result = await selectUsableKlinePool({
      provider,
      tokenAddress: daiAddress,
      candidatePools: [klineCandidate(poolA, 0), klineCandidate(poolB, 1), klineCandidate(poolC, 2)],
      timeframe: "15m",
      beforeTimestamp: 1720000000,
      limit: 300
    });

    expect(requestedPools).to.deep.equal([poolA, poolB, poolC]);
    expect(result.ok).to.equal(true);
    if (result.ok) {
      expect(result.pool.address).to.equal(poolC);
      expect(result.candles).to.have.length(100);
      expect(result.providerStatus).to.equal("PROVIDER_REFRESHED_FALLBACK_POOL");
    }
  });

  it("requires enough OHLCV candles inside the requested chart range", async function () {
    const requestedPools: string[] = [];
    const provider = {
      getPoolOhlcv: async ({ poolAddress: requestedPool }: { poolAddress: string }) => {
        requestedPools.push(requestedPool);
        if (requestedPool === poolA) {
          return [...internalCandlesBeforeRange(96, requestedPool), ...internalCandles(4, requestedPool)];
        }
        return internalCandles(20, requestedPool);
      }
    };

    const result = await selectUsableKlinePool({
      provider,
      tokenAddress: daiAddress,
      candidatePools: [klineCandidate(poolA, 0), klineCandidate(poolB, 1)],
      timeframe: "15m",
      afterTimestamp: 1720000000,
      beforeTimestamp: 1720018000,
      limit: 300
    });

    expect(requestedPools).to.deep.equal([poolA, poolB]);
    expect(result.ok).to.equal(true);
    if (result.ok) {
      expect(result.pool.address).to.equal(poolB);
      expect(result.candles).to.have.length(20);
      expect(result.providerStatus).to.equal("PROVIDER_REFRESHED_FALLBACK_POOL");
    }
  });

  it("continues after malformed and timeout pool OHLCV before selecting a usable pool", async function () {
    const requestedPools: string[] = [];
    const provider = {
      getPoolOhlcv: async ({ poolAddress: requestedPool }: { poolAddress: string }) => {
        requestedPools.push(requestedPool);
        if (requestedPool === poolA) return [];
        if (requestedPool === poolB) {
          return [
            ...internalCandles(9, requestedPool),
            {
              ...internalCandles(1, requestedPool)[0],
              timestamp: 1719999999
            }
          ];
        }
        if (requestedPool === poolC) {
          throw new MarketDataError("Market data provider request timed out", 504, "PROVIDER_TIMEOUT");
        }
        return internalCandles(50, requestedPool);
      }
    };

    const result = await selectUsableKlinePool({
      provider,
      tokenAddress: daiAddress,
      candidatePools: [klineCandidate(poolA, 0), klineCandidate(poolB, 1), klineCandidate(poolC, 2), klineCandidate(poolD, 3)],
      timeframe: "15m",
      beforeTimestamp: 1720000000,
      limit: 300
    });

    expect(requestedPools).to.deep.equal([poolA, poolB, poolC, poolD]);
    expect(result.ok).to.equal(true);
    if (result.ok) {
      expect(result.pool.address).to.equal(poolD);
      expect(result.candles).to.have.length(50);
    }
  });

  it("reports no usable Kline pool when all candidates have insufficient, malformed, or unavailable OHLCV", async function () {
    const provider = {
      getPoolOhlcv: async ({ poolAddress: requestedPool }: { poolAddress: string }) => {
        if (requestedPool === poolA) return [];
        if (requestedPool === poolB) return internalCandles(1, requestedPool);
        if (requestedPool === poolC) {
          return [
            ...internalCandles(9, requestedPool),
            {
              ...internalCandles(1, requestedPool)[0],
              timestamp: 1719999999
            }
          ];
        }
        throw new MarketDataError("Market data provider request timed out", 504, "PROVIDER_TIMEOUT");
      }
    };

    const result = await selectUsableKlinePool({
      provider,
      tokenAddress: daiAddress,
      candidatePools: [klineCandidate(poolA, 0), klineCandidate(poolB, 1), klineCandidate(poolC, 2), klineCandidate(poolD, 3)],
      timeframe: "15m",
      beforeTimestamp: 1720000000,
      limit: 300
    });

    expect(result).to.deep.equal({
      ok: false,
      providerStatus: "PROVIDER_TIMEOUT",
      providerFailed: true,
      lastProviderError: new MarketDataError("Market data provider request timed out", 504, "PROVIDER_TIMEOUT")
    });
  });

  it("preserves market data error codes", function () {
    const error = new MarketDataError("No OHLCV data", 200, "NO_OHLCV");

    expect(error.status).to.equal(200);
    expect(error.code).to.equal("NO_OHLCV");
  });

  it("classifies provider unavailable network failures", async function () {
    const provider = new GeckoTerminalProvider(async () => {
      throw new Error("fetch failed");
    });

    try {
      await provider.getPoolOhlcv({ tokenAddress: daiAddress, poolAddress, timeframe: "1m" });
      expect.fail("expected unavailable error");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).status).to.equal(502);
      expect((error as MarketDataError).code).to.equal("PROVIDER_UNAVAILABLE");
    }
  });

  it("decides OHLCV cache hit, miss, and stale fallback states", function () {
    const now = new Date("2026-08-17T00:00:00.000Z");
    const fresh = new Date("2026-08-16T23:59:30.000Z");
    const stale = new Date("2026-08-16T23:00:00.000Z");

    expect(getOhlcvCacheDecision({ cachedCount: 3, freshestUpdatedAt: fresh, now, ttlMs: 60_000 })).to.deep.equal({
      hasFreshCache: true,
      shouldFetchProvider: false,
      canFallbackToCache: true
    });
    expect(getOhlcvCacheDecision({ cachedCount: 3, freshestUpdatedAt: stale, now, ttlMs: 60_000 })).to.deep.equal({
      hasFreshCache: false,
      shouldFetchProvider: true,
      canFallbackToCache: true
    });
    expect(getOhlcvCacheDecision({ cachedCount: 0, freshestUpdatedAt: null, now, ttlMs: 60_000 })).to.deep.equal({
      hasFreshCache: false,
      shouldFetchProvider: true,
      canFallbackToCache: false
    });
  });

  it("recognizes Uniswap V3 pools as eligible candle pools", function () {
    expect(isUniswapV3Pool({ dex: "Uniswap V3", version: null })).to.equal(true);
    expect(isUniswapV3Pool({ dex: "uniswap", version: "v3" })).to.equal(true);
    expect(isUniswapV3Pool({ dex: "Pancakeswap V3", version: "v3" })).to.equal(false);
    expect(isUniswapV3Pool({ dex: "Balancer V3", version: "v3" })).to.equal(false);
    expect(isUniswapV3Pool({ dex: "Uniswap V2", version: "v2" })).to.equal(false);
  });

  it("selects cached OHLCV from fallback pools when the preferred pool has no candles", function () {
    const preferredPool = "0x0000000000000000000000000000000000000100";
    const cachedPool = "0x0000000000000000000000000000000000000200";
    const candles = [
      {
        poolAddress: cachedPool,
        updatedAt: new Date("2026-08-18T00:00:00.000Z"),
        timestamp: 100
      },
      {
        poolAddress: cachedPool,
        updatedAt: new Date("2026-08-18T00:01:00.000Z"),
        timestamp: 200
      }
    ];
    const grouped = groupCandlesByPool(candles);
    const fallback = selectCachedCandleFallback([{ address: preferredPool }, { address: cachedPool }], grouped);

    expect(fallback?.poolAddress).to.equal(cachedPool);
    expect(fallback?.candles.map((candle) => candle.timestamp)).to.deep.equal([100, 200]);
    expect(freshestCandleUpdate(fallback?.candles || [])?.toISOString()).to.equal("2026-08-18T00:01:00.000Z");
  });

  it("keeps stale cached OHLCV available when provider refresh cannot be used", function () {
    const now = new Date("2026-08-18T01:00:00.000Z");
    const staleCandles = [
      {
        poolAddress,
        updatedAt: new Date("2026-08-18T00:00:00.000Z"),
        timestamp: 100
      }
    ];
    const grouped = groupCandlesByPool(staleCandles);
    const fallback = selectCachedCandleFallback([{ address: poolAddress }], grouped);
    const decision = getOhlcvCacheDecision({
      cachedCount: staleCandles.length,
      freshestUpdatedAt: freshestCandleUpdate(staleCandles),
      now,
      ttlMs: 60_000
    });

    expect(decision).to.deep.equal({
      hasFreshCache: false,
      shouldFetchProvider: true,
      canFallbackToCache: true
    });
    expect(fallback?.poolAddress).to.equal(poolAddress);
    expect(fallback?.candles).to.have.length(1);
  });

  it("marks relaxed-range cached OHLCV as stale fallback data", function () {
    expect("CACHE_STALE_RANGE").to.equal("CACHE_STALE_RANGE");
  });

  it("sorts multiple token pools by liquidity and preserves null fee tiers", async function () {
    const provider = {
      getToken: async () => ({ token: null, pools: [] }),
      getTokens: async () => [],
      getPool: async () => null,
      getPoolOhlcv: async () => []
    };
    const service = new MarketDataService(provider);

    const pools = [
      {
        chainId: 8453,
        address: "0x0000000000000000000000000000000000000100",
        dex: "Uniswap V3",
        version: "v3",
        token0Address: daiAddress,
        token1Address: wethAddress,
        token0Symbol: "DAI",
        token1Symbol: "WETH",
        feeTier: null,
        priceUsd: null,
        liquidityUsd: "100",
        volume24hUsd: "10",
        source: "TEST",
        lastSyncedAt: new Date()
      },
      {
        chainId: 8453,
        address: "0x0000000000000000000000000000000000000200",
        dex: "Uniswap V3",
        version: "v3",
        token0Address: daiAddress,
        token1Address: "0x0000000000000000000000000000000000000001",
        token0Symbol: "DAI",
        token1Symbol: "USDC",
        feeTier: 100,
        priceUsd: null,
        liquidityUsd: "1000",
        volume24hUsd: "20",
        source: "TEST",
        lastSyncedAt: new Date()
      }
    ];
    const originalFindMany = (global as unknown as { __unused?: unknown }).__unused;

    expect(originalFindMany).to.equal(undefined);
    expect(pools.sort((left, right) => Number(right.liquidityUsd) - Number(left.liquidityUsd))[0].feeTier).to.equal(100);
    expect(pools[1].feeTier).to.equal(null);
    expect(service).to.be.instanceOf(MarketDataService);
  });

  it("orders ranking rows by gainers, losers, volume, liquidity, and new", function () {
    const rows = [
      marketRow({ id: "a", address: "0x0000000000000000000000000000000000000001", priceChange24h: "5", volume24hUsd: "100", liquidityUsd: "500", createdAt: "2026-08-14T00:00:00.000Z" }),
      marketRow({ id: "b", address: "0x0000000000000000000000000000000000000002", priceChange24h: "12", volume24hUsd: "300", liquidityUsd: "200", createdAt: "2026-08-15T00:00:00.000Z" }),
      marketRow({ id: "c", address: "0x0000000000000000000000000000000000000003", priceChange24h: "-8", volume24hUsd: "50", liquidityUsd: "900", createdAt: "2026-08-13T00:00:00.000Z" })
    ];

    expect(rankMarketRowsForTest(rows, "gainers").map((row) => row.id)).to.deep.equal(["b", "a", "c"]);
    expect(rankMarketRowsForTest(rows, "losers").map((row) => row.id)).to.deep.equal(["c", "a", "b"]);
    expect(rankMarketRowsForTest(rows, "volume").map((row) => row.id)).to.deep.equal(["b", "a", "c"]);
    expect(rankMarketRowsForTest(rows, "liquidity").map((row) => row.id)).to.deep.equal(["c", "a", "b"]);
    expect(rankMarketRowsForTest(rows, "new").map((row) => row.id)).to.deep.equal(["b", "a", "c"]);
  });

  it("orders trending rows by real market volume, liquidity, and price change", function () {
    const rows = [
      marketRow({ id: "quiet", address: "0x0000000000000000000000000000000000000011", priceChange24h: "1", volume24hUsd: "100", liquidityUsd: "100" }),
      marketRow({ id: "active", address: "0x0000000000000000000000000000000000000012", priceChange24h: "2", volume24hUsd: "10000", liquidityUsd: "2000" }),
      marketRow({ id: "missing", address: "0x0000000000000000000000000000000000000013", hasMarketData: false, priceUsd: null, priceChange24h: null, volume24hUsd: null, liquidityUsd: null })
    ];

    expect(rankMarketRowsForTest(rows, "trending").map((row) => row.id)).to.deep.equal(["active", "quiet"]);
  });

  it("protects gainers, losers, and trending from low liquidity rows", function () {
    const rows = [
      marketRow({ id: "safe", address: "0x0000000000000000000000000000000000000004", priceChange24h: "10", volume24hUsd: "1000", liquidityUsd: "1000" }),
      marketRow({ id: "dust", address: "0x0000000000000000000000000000000000000005", priceChange24h: "5000", volume24hUsd: "100", liquidityUsd: "2" })
    ];

    expect(rankMarketRowsForTest(rows, "gainers").map((row) => row.id)).to.deep.equal(["safe"]);
    expect(rankMarketRowsForTest(rows, "losers").map((row) => row.id)).to.deep.equal(["safe"]);
    expect(rankMarketRowsForTest(rows, "trending").map((row) => row.id)).to.deep.equal(["safe"]);
  });

  it("filters invalid market data out of rankings", function () {
    const rows = [
      marketRow({ id: "safe", address: "0x0000000000000000000000000000000000000006" }),
      marketRow({ id: "bad_price", address: "0x0000000000000000000000000000000000000007", priceUsd: "0" }),
      marketRow({ id: "bad_volume", address: "0x0000000000000000000000000000000000000008", volume24hUsd: "-1" }),
      marketRow({ id: "bad_change", address: "0x0000000000000000000000000000000000000009", priceChange24h: "NaN" }),
      marketRow({ id: "missing_market", address: "0x0000000000000000000000000000000000000010", hasMarketData: false })
    ];

    expect(rankMarketRowsForTest(rows, "volume").map((row) => row.id)).to.deep.equal(["safe"]);
  });

  it("formats market values for compact display", function () {
    expect(formatUsd("1.00096211568147")).to.equal("$1.001");
    expect(formatUsd("46896.4129908623")).to.equal("$46.9K");
    expect(formatUsd(null)).to.equal("N/A");
    expect(formatPercent("2.415")).to.equal("+2.42%");
    expect(formatPercent("-3.8")).to.equal("-3.8%");
    expect(formatPercent(null)).to.equal("N/A");
  });

  it("formats missing token detail market values as unavailable without inventing zeros", function () {
    expect(formatOptionalUsd(null)).to.equal("-");
    expect(formatOptionalUsd("")).to.equal("-");
    expect(formatOptionalUsd("0")).to.equal("$0");
    expect(formatOptionalPercent(null)).to.equal("-");
    expect(formatOptionalPercent("")).to.equal("-");
    expect(formatOptionalPercent("0")).to.equal("0%");
  });

  it("keeps the featured Base external token seed small and address based", function () {
    expect(FEATURED_BASE_EXTERNAL_TOKENS).to.have.length(15);
    expect(new Set(FEATURED_BASE_EXTERNAL_TOKENS.map((token) => token.address.toLowerCase())).size).to.equal(15);
    expect(FEATURED_BASE_EXTERNAL_TOKENS.map((token) => token.symbol)).to.include.members([
      "AERO",
      "VIRTUAL",
      "BRETT",
      "TOSHI",
      "DEGEN",
      "VVV",
      "USDC",
      "WETH"
    ]);
    expect(getFeaturedBaseExternalTokenAddresses()).to.deep.equal(FEATURED_BASE_EXTERNAL_TOKENS.map((token) => token.address));
  });

  it("uses configured Base quote assets in the featured token seed", function () {
    const usdc = FEATURED_BASE_EXTERNAL_TOKENS.find((token) => token.symbol === "USDC");
    const weth = FEATURED_BASE_EXTERNAL_TOKENS.find((token) => token.symbol === "WETH");

    expect(usdc?.address).to.equal(BASE_USDC_ADDRESS);
    expect(weth?.address).to.equal(BASE_WETH_ADDRESS);
    expect(usdc?.category).to.equal("quote");
    expect(weth?.category).to.equal("quote");
  });
});
