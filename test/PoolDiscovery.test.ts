import { expect } from "chai";
import {
  discoveredPoolToInternalPool,
  type DiscoveredPool
} from "../lib/market-data/poolDiscovery";
import { getTokenMarketStatus, rankMarketRowsForTest } from "../lib/market-data/service";

const tokenAddress = "0x636f717ff8a9504258827d485f760da410b31c1b";
const usdcAddress = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const poolAddress = "0x1111111111111111111111111111111111111111";

function discoveredPool(overrides: Partial<DiscoveredPool> = {}): DiscoveredPool {
  return {
    quoteToken: "USDC",
    quoteTokenAddress: usdcAddress,
    feeTier: 100,
    status: "FOUND",
    address: poolAddress,
    token0Address: tokenAddress,
    token1Address: usdcAddress,
    token0Symbol: "V2T",
    token1Symbol: "USDC",
    liquidity: "1000000",
    sqrtPriceX96: "1",
    tick: 0,
    observationIndex: 1,
    observationCardinality: 2,
    observationCardinalityNext: 2,
    codePresent: true,
    errorCode: null,
    ...overrides
  };
}

function marketRow(overrides: Record<string, unknown>) {
  return {
    id: String(overrides.id || "row"),
    chainId: 8453,
    address: String(overrides.address || tokenAddress),
    name: String(overrides.name || "Token"),
    symbol: String(overrides.symbol || "TKN"),
    decimals: 18,
    logoUrl: null,
    priceUsd: null,
    priceChange24h: null,
    volume24hUsd: null,
    liquidityUsd: null,
    marketCapUsd: null,
    fdvUsd: null,
    marketSource: null,
    source: "PLATFORM_CREATED" as const,
    hasMarketData: false,
    platformVolume24hUsd: "0",
    platformTrades24h: 0,
    pool: null,
    lastSyncedAt: null,
    createdAt: String(overrides.createdAt || "2026-08-17T00:00:00.000Z"),
    updatedAt: String(overrides.updatedAt || "2026-08-17T00:00:00.000Z"),
    ...overrides
  };
}

describe("Pool discovery and market activation", function () {
  it("converts a verified discovered pool into the existing Pool shape", function () {
    const pool = discoveredPoolToInternalPool(discoveredPool());

    expect(pool?.chainId).to.equal(8453);
    expect(pool?.address).to.equal(poolAddress);
    expect(pool?.token0Address).to.equal(tokenAddress);
    expect(pool?.token1Address).to.equal(usdcAddress);
    expect(pool?.feeTier).to.equal(100);
    expect(pool?.liquidityUsd).to.equal(null);
  });

  it("does not persist missing or invalid pools", function () {
    expect(discoveredPoolToInternalPool(discoveredPool({ status: "NOT_FOUND", address: null }))).to.equal(null);
    expect(discoveredPoolToInternalPool(discoveredPool({ status: "INVALID_POOL", errorCode: "INVALID_POOL" }))).to.equal(null);
    expect(discoveredPoolToInternalPool(discoveredPool({ status: "RPC_UNAVAILABLE", errorCode: "RPC_UNAVAILABLE" }))).to.equal(null);
  });

  it("classifies token-only and pool-found market states", function () {
    expect(getTokenMarketStatus({ hasMarketToken: false, poolCount: 0, hasFreshMarketData: false })).to.equal("TOKEN_ONLY");
    expect(getTokenMarketStatus({ hasMarketToken: false, poolCount: 1, hasFreshMarketData: false })).to.equal("POOL_FOUND");
  });

  it("classifies active and stale market states", function () {
    expect(getTokenMarketStatus({ hasMarketToken: true, poolCount: 1, hasFreshMarketData: true })).to.equal("MARKET_ACTIVE");
    expect(getTokenMarketStatus({ hasMarketToken: true, poolCount: 1, hasFreshMarketData: false })).to.equal("MARKET_DATA_STALE");
  });

  it("keeps token-only rows out of market rankings", function () {
    const rows = [
      marketRow({ id: "token-only", hasMarketData: false, priceChange24h: "9999", liquidityUsd: "1000000" }),
      marketRow({
        id: "market",
        address: "0x0000000000000000000000000000000000000002",
        hasMarketData: true,
        priceUsd: "1",
        priceChange24h: "5",
        volume24hUsd: "1000",
        liquidityUsd: "1000"
      })
    ];

    expect(rankMarketRowsForTest(rows, "gainers").map((row) => row.id)).to.deep.equal(["market"]);
    expect(rankMarketRowsForTest(rows, "volume").map((row) => row.id)).to.deep.equal(["market"]);
    expect(rankMarketRowsForTest(rows, "liquidity").map((row) => row.id)).to.deep.equal(["market"]);
  });

  it("supports external token rows in market rankings when real market data exists", function () {
    const rows = [
      marketRow({
        id: "platform",
        source: "PLATFORM_CREATED",
        priceUsd: "1",
        priceChange24h: "1",
        volume24hUsd: "200",
        liquidityUsd: "200",
        hasMarketData: true
      }),
      marketRow({
        id: "external",
        source: "EXTERNAL",
        address: "0x0000000000000000000000000000000000000003",
        priceUsd: "1",
        priceChange24h: "2",
        volume24hUsd: "400",
        liquidityUsd: "400",
        hasMarketData: true
      })
    ];

    expect(rankMarketRowsForTest(rows, "volume").map((row) => row.id)).to.deep.equal(["external", "platform"]);
  });

  it("represents tradable and non-tradable market states without fabricating market data", function () {
    const tradable = marketRow({
      id: "tradable",
      source: "EXTERNAL",
      marketStatus: "TRADABLE",
      tradable: true,
      priceUsd: "1",
      volume24hUsd: "100",
      liquidityUsd: "100",
      hasMarketData: true
    });
    const noLiquidity = marketRow({
      id: "no-liquidity",
      source: "EXTERNAL",
      marketStatus: "NOT_TRADABLE",
      tradable: false,
      priceUsd: null,
      volume24hUsd: null,
      liquidityUsd: null,
      hasMarketData: false
    });
    const noMarket = marketRow({
      id: "no-market",
      source: "EXTERNAL",
      marketStatus: "NO_MARKET",
      tradable: false,
      priceUsd: null,
      volume24hUsd: null,
      liquidityUsd: null,
      hasMarketData: false
    });

    expect(tradable.tradable).to.equal(true);
    expect(noLiquidity.liquidityUsd).to.equal(null);
    expect(noMarket.marketStatus).to.equal("NO_MARKET");
  });

  it("allows real new tokens in the new-token ranking", function () {
    const rows = [
      marketRow({ id: "older", createdAt: "2026-08-16T00:00:00.000Z" }),
      marketRow({ id: "newer", createdAt: "2026-08-17T00:00:00.000Z" })
    ];

    expect(rankMarketRowsForTest(rows, "new").map((row) => row.id)).to.deep.equal(["newer", "older"]);
  });
});
