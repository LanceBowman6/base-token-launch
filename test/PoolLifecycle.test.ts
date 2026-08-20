import { expect } from "chai";
import {
  MAX_UINT160,
  Q96,
  calculateInitialSqrtPriceX96,
  integerSqrt,
  sortTokenAddresses
} from "../lib/liquidity/priceMath";
import {
  PoolLifecycleError,
  assertSupportedFeeTier,
  buildPoolLifecycleConfig
} from "../lib/liquidity/poolLifecycle";

const tokenAddress = "0x636f717ff8a9504258827d485f760da410b31c1b";
const usdcAddress = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const wethAddress = "0x4200000000000000000000000000000000000006";

describe("Pool lifecycle price and config validation", function () {
  it("sorts token addresses for Uniswap V3 token0/token1", function () {
    expect(sortTokenAddresses(tokenAddress, usdcAddress)).to.deep.equal({
      token0: tokenAddress,
      token1: usdcAddress
    });

    expect(sortTokenAddresses(wethAddress, tokenAddress)).to.deep.equal({
      token0: wethAddress,
      token1: tokenAddress
    });
  });

  it("rejects identical token addresses", function () {
    expect(() => sortTokenAddresses(tokenAddress, tokenAddress)).to.throw("token addresses cannot be the same");
  });

  it("returns Q96 for a 1:1 price with matching decimals", function () {
    const result = calculateInitialSqrtPriceX96({
      tokenAddress,
      quoteTokenAddress: wethAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 18,
      initialPrice: "1",
      priceDirection: "QUOTE_PER_TOKEN"
    });

    expect(result.sqrtPriceX96).to.equal(Q96.toString());
  });

  it("handles 18 decimals token against 6 decimals USDC", function () {
    const result = calculateInitialSqrtPriceX96({
      tokenAddress,
      quoteTokenAddress: usdcAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 6,
      initialPrice: "0.01",
      priceDirection: "QUOTE_PER_TOKEN"
    });
    const expected = integerSqrt((10_000n * Q96 * Q96) / 10n ** 18n);

    expect(result.token0).to.equal(tokenAddress);
    expect(result.token1).to.equal(usdcAddress);
    expect(result.sqrtPriceX96).to.equal(expected.toString());
  });

  it("handles reverse TOKEN_PER_QUOTE direction", function () {
    const quotePerToken = calculateInitialSqrtPriceX96({
      tokenAddress,
      quoteTokenAddress: usdcAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 6,
      initialPrice: "0.01",
      priceDirection: "QUOTE_PER_TOKEN"
    });
    const tokenPerQuote = calculateInitialSqrtPriceX96({
      tokenAddress,
      quoteTokenAddress: usdcAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 6,
      initialPrice: "100",
      priceDirection: "TOKEN_PER_QUOTE"
    });

    expect(tokenPerQuote.sqrtPriceX96).to.equal(quotePerToken.sqrtPriceX96);
  });

  it("rejects invalid price and decimals", function () {
    expect(() =>
      calculateInitialSqrtPriceX96({
        tokenAddress,
        quoteTokenAddress: usdcAddress,
        tokenDecimals: 18,
        quoteTokenDecimals: 6,
        initialPrice: "0",
        priceDirection: "QUOTE_PER_TOKEN"
      })
    ).to.throw("price must be greater than 0");

    expect(() =>
      calculateInitialSqrtPriceX96({
        tokenAddress,
        quoteTokenAddress: usdcAddress,
        tokenDecimals: 99,
        quoteTokenDecimals: 6,
        initialPrice: "1",
        priceDirection: "QUOTE_PER_TOKEN"
      })
    ).to.throw("tokenDecimals must be an integer between 0 and 36");
  });

  it("keeps sqrtPriceX96 inside uint160 for ordinary launch prices", function () {
    const result = calculateInitialSqrtPriceX96({
      tokenAddress,
      quoteTokenAddress: usdcAddress,
      tokenDecimals: 18,
      quoteTokenDecimals: 6,
      initialPrice: "1000000",
      priceDirection: "QUOTE_PER_TOKEN"
    });

    expect(BigInt(result.sqrtPriceX96)).to.be.greaterThan(0n);
    expect(BigInt(result.sqrtPriceX96)).to.be.lessThanOrEqual(MAX_UINT160);
  });

  it("validates supported fee tiers", function () {
    expect(() => assertSupportedFeeTier(100)).to.not.throw();
    expect(() => assertSupportedFeeTier(2500)).to.throw(PoolLifecycleError, "feeTier must be 100, 500, 3000, or 10000");
  });

  it("builds lifecycle config from LaunchConfig liquidity JSON", function () {
    const result = buildPoolLifecycleConfig({
      id: "config-id",
      creatorAddress: "0x2ee8e10f5511c5b3948a03f5cef2835a338fb5db",
      tokenAddress,
      symbol: "V2T",
      decimals: 18,
      chainId: 8453,
      liquidityEnabled: true,
      liquidityConfig: {
        quoteToken: usdcAddress,
        feeTier: 100,
        initialPrice: "0.01",
        priceDirection: "QUOTE_PER_TOKEN"
      }
    });

    expect(result.quoteTokenSymbol).to.equal("USDC");
    expect(result.quoteTokenDecimals).to.equal(6);
    expect(result.feeTier).to.equal(100);
  });

  it("rejects token equal quote token in lifecycle config", function () {
    expect(() =>
      buildPoolLifecycleConfig({
        id: "config-id",
        creatorAddress: "0x2ee8e10f5511c5b3948a03f5cef2835a338fb5db",
        tokenAddress,
        symbol: "V2T",
        decimals: 18,
        chainId: 8453,
        liquidityEnabled: true,
        liquidityConfig: {
          quoteToken: tokenAddress,
          feeTier: 100,
          initialPrice: "0.01",
          priceDirection: "QUOTE_PER_TOKEN"
        }
      })
    ).to.throw("quote token cannot equal token");
  });
});
