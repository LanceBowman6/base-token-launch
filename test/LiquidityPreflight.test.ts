import { expect } from "chai";
import {
  getLiquidityPreflightStatus,
  isPriceWithinTolerance,
  validatePreflightTickRange
} from "../lib/liquidity/liquidityPreflight";

describe("Liquidity preflight status", function () {
  it("blocks manual liquidity when the pool has not been created", function () {
    expect(
      getLiquidityPreflightStatus({
        poolAddress: null,
        poolInitialized: false,
        priceOk: false,
        tickRangeOk: false,
        tokenBalanceOk: true,
        quoteBalanceOk: true,
        tokenApprovalOk: false,
        quoteApprovalOk: false
      })
    ).to.equal("POOL_NOT_CREATED");
  });

  it("requires initialization before minting when the pool exists without slot0 price", function () {
    expect(
      getLiquidityPreflightStatus({
        poolAddress: "0x1111111111111111111111111111111111111111",
        poolInitialized: false,
        priceOk: false,
        tickRangeOk: false,
        tokenBalanceOk: true,
        quoteBalanceOk: true,
        tokenApprovalOk: false,
        quoteApprovalOk: false
      })
    ).to.equal("READY_TO_INITIALIZE");
  });

  it("blocks when initialized pool checks fail", function () {
    expect(
      getLiquidityPreflightStatus({
        poolAddress: "0x1111111111111111111111111111111111111111",
        poolInitialized: true,
        priceOk: false,
        tickRangeOk: true,
        tokenBalanceOk: true,
        quoteBalanceOk: true,
        tokenApprovalOk: true,
        quoteApprovalOk: true
      })
    ).to.equal("BLOCKED");

    expect(
      getLiquidityPreflightStatus({
        poolAddress: "0x1111111111111111111111111111111111111111",
        poolInitialized: true,
        priceOk: true,
        tickRangeOk: true,
        tokenBalanceOk: false,
        quoteBalanceOk: true,
        tokenApprovalOk: true,
        quoteApprovalOk: true
      })
    ).to.equal("BLOCKED");
  });

  it("requires manual approval when pool and balances are ready but allowance is low", function () {
    expect(
      getLiquidityPreflightStatus({
        poolAddress: "0x1111111111111111111111111111111111111111",
        poolInitialized: true,
        priceOk: true,
        tickRangeOk: true,
        tokenBalanceOk: true,
        quoteBalanceOk: true,
        tokenApprovalOk: false,
        quoteApprovalOk: true
      })
    ).to.equal("APPROVAL_REQUIRED");
  });

  it("allows manual liquidity only after every read-only check passes", function () {
    expect(
      getLiquidityPreflightStatus({
        poolAddress: "0x1111111111111111111111111111111111111111",
        poolInitialized: true,
        priceOk: true,
        tickRangeOk: true,
        tokenBalanceOk: true,
        quoteBalanceOk: true,
        tokenApprovalOk: true,
        quoteApprovalOk: true
      })
    ).to.equal("READY_FOR_MANUAL_LIQUIDITY");
  });
});

describe("Liquidity preflight price and tick checks", function () {
  it("accepts sqrtPriceX96 values inside tolerance", function () {
    expect(isPriceWithinTolerance(10050n, 10000n, 100n)).to.equal(true);
    expect(isPriceWithinTolerance(9900n, 10000n, 100n)).to.equal(true);
  });

  it("rejects price mismatch and zero price", function () {
    expect(isPriceWithinTolerance(10200n, 10000n, 100n)).to.equal(false);
    expect(isPriceWithinTolerance(0n, 10000n, 100n)).to.equal(false);
    expect(isPriceWithinTolerance(10000n, 0n, 100n)).to.equal(false);
  });

  it("validates tick spacing, order, and bounds", function () {
    expect(validatePreflightTickRange(-6000, 6000, 60)).to.equal(true);
    expect(validatePreflightTickRange(-6001, 6000, 60)).to.equal(false);
    expect(validatePreflightTickRange(6000, 6000, 60)).to.equal(false);
    expect(validatePreflightTickRange(-887280, 6000, 60)).to.equal(false);
    expect(validatePreflightTickRange(-6000, 887280, 60)).to.equal(false);
  });
});
