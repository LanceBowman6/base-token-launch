import { expect } from "chai";
import {
  getLaunchMarketReadiness,
  getLaunchStatusAfterExecutionError,
  getLaunchStatusAfterExecutionResult
} from "../lib/tokenLaunchStatus";

describe("Token launch post-create synchronization", function () {
  it("marks successful token creation as EXECUTED", function () {
    expect(getLaunchStatusAfterExecutionResult()).to.equal("EXECUTED");
  });

  it("does not mark failed token creation as EXECUTED", function () {
    expect(getLaunchStatusAfterExecutionError("CHAIN_VERIFICATION_FAILED")).to.equal("FAILED");
  });

  it("marks reverted transactions as FAILED", function () {
    expect(getLaunchStatusAfterExecutionError("TRANSACTION_REVERTED")).to.equal("FAILED");
  });

  it("keeps pending or temporarily unavailable RPC states as CREATING", function () {
    expect(getLaunchStatusAfterExecutionError("RPC_TIMEOUT")).to.equal("CREATING");
    expect(getLaunchStatusAfterExecutionError("RPC_UNAVAILABLE")).to.equal("CREATING");
    expect(getLaunchStatusAfterExecutionError("RPC_RATE_LIMITED")).to.equal("CREATING");
  });

  it("marks missing TokenCreated events as FAILED", function () {
    expect(getLaunchStatusAfterExecutionError("TOKEN_CREATION_EVENT_NOT_FOUND")).to.equal("FAILED");
  });

  it("treats duplicate transactionHash as an already executed launch", function () {
    expect(getLaunchStatusAfterExecutionResult("DUPLICATE_TRANSACTION")).to.equal("EXECUTED");
  });

  it("keeps a new Token independent from MarketToken", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: false,
      poolCount: 0,
      tradeCount: 0
    });

    expect(readiness.marketDataStatus).to.equal("NO_MARKET_DATA");
  });

  it("reports no pool for a new Token without liquidity", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: false,
      poolCount: 0,
      tradeCount: 0
    });

    expect(readiness.poolStatus).to.equal("NO_POOL");
  });

  it("reports no trades for a newly created Token", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: false,
      poolCount: 0,
      tradeCount: 0
    });

    expect(readiness.tradeStatus).to.equal("NO_TRADES");
  });

  it("detects a new Token with an existing pool", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: false,
      poolCount: 1,
      tradeCount: 0
    });

    expect(readiness.poolStatus).to.equal("POOL_AVAILABLE");
  });

  it("detects a new Token with market data", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: true,
      poolCount: 1,
      tradeCount: 0
    });

    expect(readiness.marketDataStatus).to.equal("AVAILABLE");
  });

  it("keeps Token Detail usable when market data is unavailable", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: false,
      poolCount: 0,
      tradeCount: 0
    });

    expect(readiness.marketDataStatus).to.equal("NO_MARKET_DATA");
  });

  it("marks TradingPanel as NO_LIQUIDITY without market data and pool", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: false,
      poolCount: 0,
      tradeCount: 0
    });

    expect(readiness.tradingStatus).to.equal("NO_LIQUIDITY");
  });

  it("marks TradingPanel as READY when market data and pool exist", function () {
    const readiness = getLaunchMarketReadiness({
      hasMarketToken: true,
      poolCount: 2,
      tradeCount: 1
    });

    expect(readiness.tradingStatus).to.equal("READY");
    expect(readiness.tradeStatus).to.equal("TRADES_AVAILABLE");
  });
});
