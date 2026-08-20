import { expect } from "chai";
import {
  calculateTradingStats,
  formatUsdRaw,
  getRangeStart,
  parseStatsAddress,
  parseTradingStatsRange
} from "../lib/trading/analytics";

function trade(overrides: Partial<Parameters<typeof calculateTradingStats>[0][number]> = {}) {
  return {
    walletAddress: "0x0000000000000000000000000000000000000001",
    side: "BUY" as const,
    amountIn: "1000000",
    amountOut: "1000000000000000000",
    inputTokenSymbol: "USDC",
    outputTokenSymbol: "DAI",
    ...overrides
  };
}

describe("Trading analytics", function () {
  it("returns zero stats when Trade count is zero", function () {
    expect(calculateTradingStats([])).to.deep.equal({
      volumeUsd: "0",
      trades: 0,
      buyVolumeUsd: "0",
      sellVolumeUsd: "0",
      buyTrades: 0,
      sellTrades: 0,
      uniqueTraders: 0
    });
  });

  it("calculates BUY Trade platform volume from USDC input", function () {
    const stats = calculateTradingStats([trade({ amountIn: "2500000" })]);

    expect(stats.volumeUsd).to.equal("2.5");
    expect(stats.buyVolumeUsd).to.equal("2.5");
    expect(stats.sellVolumeUsd).to.equal("0");
    expect(stats.buyTrades).to.equal(1);
    expect(stats.sellTrades).to.equal(0);
  });

  it("calculates SELL Trade platform volume from USDC output", function () {
    const stats = calculateTradingStats([
      trade({
        side: "SELL",
        amountIn: "1000000000000000000",
        amountOut: "990000",
        inputTokenSymbol: "DAI",
        outputTokenSymbol: "USDC"
      })
    ]);

    expect(stats.volumeUsd).to.equal("0.99");
    expect(stats.buyVolumeUsd).to.equal("0");
    expect(stats.sellVolumeUsd).to.equal("0.99");
    expect(stats.buyTrades).to.equal(0);
    expect(stats.sellTrades).to.equal(1);
  });

  it("calculates BUY + SELL and unique traders", function () {
    const stats = calculateTradingStats([
      trade({ walletAddress: "0x0000000000000000000000000000000000000001", amountIn: "1000000" }),
      trade({
        walletAddress: "0x0000000000000000000000000000000000000002",
        side: "SELL",
        amountIn: "1000000000000000000",
        amountOut: "2000000",
        inputTokenSymbol: "DAI",
        outputTokenSymbol: "USDC"
      })
    ]);

    expect(stats.volumeUsd).to.equal("3");
    expect(stats.trades).to.equal(2);
    expect(stats.buyTrades).to.equal(1);
    expect(stats.sellTrades).to.equal(1);
    expect(stats.uniqueTraders).to.equal(2);
  });

  it("formats raw USDC amounts without using floating point math", function () {
    expect(formatUsdRaw(1n)).to.equal("0.000001");
    expect(formatUsdRaw(1_000_000n)).to.equal("1");
    expect(formatUsdRaw(123_450_000n)).to.equal("123.45");
  });

  it("validates stats ranges and token addresses", function () {
    expect(parseTradingStatsRange(null)).to.equal("24h");
    expect(parseTradingStatsRange("7d")).to.equal("7d");
    expect(parseTradingStatsRange("30d")).to.equal("30d");
    expect(() => parseTradingStatsRange("99d")).to.throw("range must be 24h, 7d, 30d, or all");
    expect(parseStatsAddress("0x50c5725949a6f0c72e6c4a641f24049a917db0cb")).to.equal("0x50c5725949a6f0c72e6c4a641f24049a917db0cb");
    expect(() => parseStatsAddress("bad")).to.throw("address must be a valid Ethereum address");
  });

  it("computes 24h, 7d, 30d, and all range starts", function () {
    const now = new Date("2026-08-17T12:00:00.000Z");

    expect(getRangeStart("24h", now)?.toISOString()).to.equal("2026-08-16T12:00:00.000Z");
    expect(getRangeStart("7d", now)?.toISOString()).to.equal("2026-08-10T12:00:00.000Z");
    expect(getRangeStart("30d", now)?.toISOString()).to.equal("2026-07-18T12:00:00.000Z");
    expect(getRangeStart("all", now)).to.equal(null);
  });
});
