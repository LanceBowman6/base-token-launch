import { expect } from "chai";
import {
  LIQUIDITY_SLIPPAGE_BPS,
  applySlippage,
  calculateLiquidityMintParams,
  calculateTickRange,
  getTickSpacing,
  parseDecimalUnits
} from "../lib/liquidity/liquidityMath";
import {
  getExistingLiquidityPositionKey,
  getLiquidityStatus,
  getLiquidityPositionLifecycleStatus,
  isRecoverableLiquidityError,
  readLiquidityAmounts
} from "../lib/liquidity/liquidityPosition";

const tokenAddress = "0x636f717ff8a9504258827d485f760da410b31c1b";
const usdcAddress = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const wethAddress = "0x4200000000000000000000000000000000000006";
const wallet = "0x2ee8e10f5511c5b3948a03f5cef2835a338fb5db";

describe("Liquidity position preparation", function () {
  it("parses token and quote liquidity amounts using token decimals", function () {
    expect(parseDecimalUnits("1000", 18, "tokenLiquidity")).to.equal(1000n * 10n ** 18n);
    expect(parseDecimalUnits("25.5", 6, "quoteLiquidity")).to.equal(25_500_000n);
  });

  it("maps token and quote amounts to amount0/amount1 by sorted token order", function () {
    const params = calculateLiquidityMintParams({
      tokenAddress,
      quoteTokenAddress: usdcAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 6,
      feeTier: 100,
      currentTick: -276325,
      tokenLiquidity: "1000",
      quoteLiquidity: "10",
      recipient: wallet,
      deadline: 123n
    });

    expect(params.token0).to.equal(tokenAddress);
    expect(params.token1).to.equal(usdcAddress);
    expect(params.amount0Desired).to.equal((1000n * 10n ** 18n).toString());
    expect(params.amount1Desired).to.equal("10000000");
    expect(params.amount0Min).to.equal(applySlippage(1000n * 10n ** 18n, LIQUIDITY_SLIPPAGE_BPS).toString());
    expect(params.amount1Min).to.equal("9950000");
  });

  it("maps reverse token order without flipping desired amounts incorrectly", function () {
    const params = calculateLiquidityMintParams({
      tokenAddress,
      quoteTokenAddress: wethAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 18,
      feeTier: 3000,
      currentTick: 0,
      tokenLiquidity: "1000",
      quoteLiquidity: "1",
      recipient: wallet,
      deadline: 123n
    });

    expect(params.token0).to.equal(wethAddress);
    expect(params.token1).to.equal(tokenAddress);
    expect(params.amount0Desired).to.equal((1n * 10n ** 18n).toString());
    expect(params.amount1Desired).to.equal((1000n * 10n ** 18n).toString());
  });

  it("calculates valid tick ranges by fee tier spacing", function () {
    expect(getTickSpacing(100)).to.equal(1);
    expect(getTickSpacing(500)).to.equal(10);
    expect(getTickSpacing(3000)).to.equal(60);
    expect(getTickSpacing(10000)).to.equal(200);

    const range = calculateTickRange(12345, 3000);
    expect(range.tickLower % range.tickSpacing).to.equal(0);
    expect(range.tickUpper % range.tickSpacing).to.equal(0);
    expect(range.tickLower).to.be.lessThan(range.tickUpper);
    expect(12345).to.be.greaterThanOrEqual(range.tickLower);
    expect(12345).to.be.lessThanOrEqual(range.tickUpper);
  });

  it("rejects invalid fee tiers, decimals, and zero min amounts", function () {
    expect(() => getTickSpacing(2500)).to.throw("feeTier must be 100, 500, 3000, or 10000");
    expect(() => parseDecimalUnits("1", 99, "tokenLiquidity")).to.throw("tokenLiquidityDecimals must be an integer");
    expect(applySlippage(1n, 10000n)).to.equal(0n);
    expect(() =>
      calculateLiquidityMintParams({
        tokenAddress,
        quoteTokenAddress: usdcAddress,
        tokenDecimals: 18,
        quoteTokenDecimals: 6,
        feeTier: 100,
        currentTick: 0,
        tokenLiquidity: "0.000000000000000001",
        quoteLiquidity: "0.000001",
        recipient: wallet,
        deadline: 123n,
        slippageBps: 9999n
      })
    ).to.throw("liquidity slippage is out of range");
  });

  it("classifies approval and pool readiness state", function () {
    expect(
      getLiquidityStatus({
        poolStatus: "POOL_NOT_CREATED",
        poolAddress: null,
        mintParams: null,
        tokenAllowance: { requiredAmount: "0", currentAllowance: null, sufficient: null },
        quoteAllowance: { requiredAmount: "0", currentAllowance: null, sufficient: null }
      })
    ).to.equal("NOT_CREATED");

    expect(
      getLiquidityStatus({
        poolStatus: "READY",
        poolAddress: "0x1111111111111111111111111111111111111111",
        mintParams: {} as never,
        tokenAllowance: { requiredAmount: "1", currentAllowance: "0", sufficient: false },
        quoteAllowance: { requiredAmount: "1", currentAllowance: "1", sufficient: true }
      })
    ).to.equal("APPROVAL_REQUIRED");

    expect(
      getLiquidityPositionLifecycleStatus({
        preparation: {
          poolStatus: "READY",
          poolAddress: "0x1111111111111111111111111111111111111111",
          mintParams: {} as never,
          tokenAllowance: { requiredAmount: "1", currentAllowance: "1", sufficient: true },
          quoteAllowance: { requiredAmount: "1", currentAllowance: "1", sufficient: true }
        }
      })
    ).to.equal("MINT_READY");
  });

  it("classifies active, recovery required, and failed liquidity states", function () {
    expect(getLiquidityPositionLifecycleStatus({ preparation: null, hasActivePosition: true })).to.equal("ACTIVE");
    expect(getLiquidityPositionLifecycleStatus({ preparation: null, errorCode: "RPC_UNAVAILABLE" })).to.equal("RECOVERY_REQUIRED");
    expect(getLiquidityPositionLifecycleStatus({ preparation: null, errorCode: "RPC_TIMEOUT" })).to.equal("RECOVERY_REQUIRED");
    expect(getLiquidityPositionLifecycleStatus({ preparation: null, errorCode: "RPC_RATE_LIMITED" })).to.equal("RECOVERY_REQUIRED");
    expect(getLiquidityPositionLifecycleStatus({ preparation: null, errorCode: "TRANSACTION_REVERTED" })).to.equal("FAILED");
  });

  it("does not classify transient RPC failures as terminal failures", function () {
    expect(isRecoverableLiquidityError("RPC_UNAVAILABLE")).to.equal(true);
    expect(isRecoverableLiquidityError("RPC_TIMEOUT")).to.equal(true);
    expect(isRecoverableLiquidityError("RPC_RATE_LIMITED")).to.equal(true);
    expect(isRecoverableLiquidityError("LIQUIDITY_POSITION_NOT_FOUND")).to.equal(false);
  });

  it("prefers duplicate transaction hash over duplicate position token id", function () {
    expect(getExistingLiquidityPositionKey({ byTransactionHash: { id: "tx" }, byPositionTokenId: { id: "pos" } })).to.equal(
      "transactionHash"
    );
    expect(getExistingLiquidityPositionKey({ byTransactionHash: null, byPositionTokenId: { id: "pos" } })).to.equal(
      "positionTokenId"
    );
    expect(getExistingLiquidityPositionKey({ byTransactionHash: null, byPositionTokenId: null })).to.equal(null);
  });

  it("reads liquidity amounts from existing LaunchConfig JSON", function () {
    expect(readLiquidityAmounts({ tokenLiquidity: "100", quoteLiquidity: "1" })).to.deep.equal({
      tokenLiquidity: "100",
      quoteLiquidity: "1"
    });
  });
});
