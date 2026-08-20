import { expect } from "chai";
import { decodeFunctionData, zeroAddress, type Address, type Hex } from "viem";
import { UNISWAP_V3_SWAP_ROUTER_02_ABI } from "../lib/trading/abis";
import { BASE_USDC_ADDRESS, BASE_WETH_ADDRESS, TRADING_CHAIN_ID, UNISWAP_V3_FACTORY_ADDRESS } from "../lib/trading/constants";
import { encodeV3Path, QuoteService } from "../lib/trading/quote";
import { checkBaseRpcHealth, classifyRpcError, withRpcTimeout } from "../lib/trading/rpc";
import { buildSwapRouterCall, getAllowanceStatus, getQuoteErrorMessage, getSwapDeadline, isAmountWithinBalance, isDeadlineExpired, isWritePending } from "../lib/trading/swap";
import { TradingError } from "../lib/trading/types";
import { parseQuoteQuery } from "../lib/trading/validation";

const daiAddress = "0x50c5725949a6f0c72e6c4a641f24049a917db0cb";
const v2tAddress = "0x636f717ff8a9504258827d485f760da410b31c1b";
const brettAddress = "0x532f27101965dd16442e59d40670faf5ebb142e4";
const toshiAddress = "0xac1bd2486aaf3b5c0fc1d5d5b4d2b3bda9b4a0f9";
const directPool = "0x1111111111111111111111111111111111111111" as Address;
const wethPoolA = "0x2222222222222222222222222222222222222222" as Address;
const wethPoolB = "0x3333333333333333333333333333333333333333" as Address;

type QuoteMockOptions = {
  chainId?: number;
  decimals?: Record<string, number | null>;
  amountOut?: bigint;
  gasEstimate?: bigint;
  factoryPools?: Record<string, Address>;
  failDecimals?: boolean;
  failRpc?: boolean;
};

function quoteCandidate({
  tokenIn = BASE_USDC_ADDRESS,
  tokenOut = brettAddress as Address,
  poolAddress = directPool,
  liquidity = "1000",
  sqrtPriceX96 = "79228162514264337593543950336",
  feeTier = 500,
  status = "TRADABLE"
}: {
  tokenIn?: Address;
  tokenOut?: Address;
  poolAddress?: Address | null;
  liquidity?: string | null;
  sqrtPriceX96?: string | null;
  feeTier?: number;
  status?: "POOL_NOT_FOUND" | "POOL_UNINITIALIZED" | "NO_LIQUIDITY" | "TRADABLE" | "RPC_UNAVAILABLE";
} = {}) {
  return {
    poolAddress,
    token0Address: tokenIn,
    token1Address: tokenOut,
    feeTier,
    quoteToken: "USDC" as const,
    quoteTokenAddress: tokenIn,
    baseTokenAddress: tokenOut,
    liquidity,
    sqrtPriceX96,
    tick: sqrtPriceX96 ? 0 : null,
    price: null,
    exists: Boolean(poolAddress),
    initialized: Boolean(sqrtPriceX96),
    tradable: status === "TRADABLE",
    status,
    errorCode: null
  };
}

function mockQuoteClient(options: QuoteMockOptions = {}) {
  const decimals = new Map(
    Object.entries({
      [BASE_USDC_ADDRESS.toLowerCase()]: 6,
      [BASE_WETH_ADDRESS.toLowerCase()]: 18,
      [daiAddress.toLowerCase()]: 18,
      [v2tAddress.toLowerCase()]: 18,
      [brettAddress.toLowerCase()]: 18,
      [toshiAddress.toLowerCase()]: 18,
      ...(options.decimals || {})
    })
  );
  const factoryPools = options.factoryPools || {};

  return {
    getChainId: async () => options.chainId ?? TRADING_CHAIN_ID,
    readContract: async ({ address, functionName, args }: { address: Address; functionName: string; args?: unknown[] }) => {
      if (options.failRpc) {
        throw new Error("fetch failed");
      }

      if (functionName === "decimals") {
        if (options.failDecimals) {
          throw new Error("decimals reverted");
        }
        const value = decimals.get(address.toLowerCase());
        if (value === null || value === undefined) {
          throw new Error("decimals unavailable");
        }
        return value;
      }

      if (address.toLowerCase() === UNISWAP_V3_FACTORY_ADDRESS.toLowerCase() && functionName === "getPool") {
        const [tokenA, tokenB, fee] = args as [string, string, number];
        return factoryPools[poolKey(tokenA, tokenB, fee)] || zeroAddress;
      }

      throw new Error(`unsupported read ${functionName}`);
    },
    multicall: async ({ contracts }: { contracts: Array<{ address: Address; functionName: string }> }) => {
      const poolAddress = contracts[0].address.toLowerCase();
      const pair = Object.entries(factoryPools).find(([, pool]) => pool.toLowerCase() === poolAddress)?.[0].split(":");
      if (!pair) {
        throw new Error("pool missing");
      }
      const [token0, token1, fee] = pair;
      return contracts.map((contract) => {
        if (contract.functionName === "token0") return token0;
        if (contract.functionName === "token1") return token1;
        if (contract.functionName === "fee") return Number(fee);
        if (contract.functionName === "liquidity") return 1000n;
        if (contract.functionName === "slot0") return [1n, 0, 0, 0, 0, 0, true];
        throw new Error(`unsupported multicall ${contract.functionName}`);
      });
    },
    simulateContract: async () => ({
      result: [options.amountOut ?? 1_000_000_000_000_000_000n, 0n, 0, options.gasEstimate ?? 85_000n]
    })
  } as unknown as ConstructorParameters<typeof QuoteService>[0];
}

function mockRouteService(candidates: ReturnType<typeof quoteCandidate>[]) {
  return {
    getTradableMarket: async ({ tokenIn, tokenOut }: { tokenIn: Address; tokenOut: Address }) => ({
      chainId: TRADING_CHAIN_ID,
      tokenAddress: tokenOut,
      tokenIn,
      tokenOut,
      candidates,
      bestPool: candidates.find((candidate) => candidate.tradable) || null,
      tradable: candidates.some((candidate) => candidate.tradable)
    })
  } as unknown as ConstructorParameters<typeof QuoteService>[2];
}

function poolKey(tokenA: string, tokenB: string, fee: number) {
  const [token0, token1] = [tokenA.toLowerCase(), tokenB.toLowerCase()].sort();
  return `${token0}:${token1}:${fee}`;
}

describe("Trading quote validation", function () {
  it("accepts a valid raw quote query", function () {
    const query = parseQuoteQuery(
      new URLSearchParams({
        tokenIn: BASE_USDC_ADDRESS,
        tokenOut: daiAddress,
        amountIn: "1000000",
        slippage: "50",
        chainId: String(TRADING_CHAIN_ID)
      })
    );

    expect(query.tokenIn).to.equal(BASE_USDC_ADDRESS);
    expect(query.amountIn).to.equal(1000000n);
    expect(query.slippageBps).to.equal(50);
    expect(query.chainId).to.equal(8453);
  });

  it("accepts buy and sell quote parameters", function () {
    const buy = parseQuoteQuery(
      new URLSearchParams({
        tokenIn: BASE_USDC_ADDRESS,
        tokenOut: daiAddress,
        amountIn: "1000000",
        slippage: "50",
        chainId: "8453"
      })
    );
    const sell = parseQuoteQuery(
      new URLSearchParams({
        tokenIn: daiAddress,
        tokenOut: BASE_USDC_ADDRESS,
        amountIn: "1000000000000000000",
        slippage: "100",
        chainId: "8453"
      })
    );

    expect(buy.amountIn).to.equal(1000000n);
    expect(sell.amountIn).to.equal(1000000000000000000n);
    expect(buy.tokenIn).to.equal(BASE_USDC_ADDRESS);
    expect(sell.tokenOut).to.equal(BASE_USDC_ADDRESS);
  });

  it("rejects invalid token addresses", function () {
    expect(() =>
      parseQuoteQuery(
        new URLSearchParams({
          tokenIn: "bad",
          tokenOut: daiAddress,
          amountIn: "1000000",
          slippage: "50",
          chainId: "8453"
        })
      )
    ).to.throw("tokenIn must be a valid Ethereum address");
  });

  it("rejects invalid amount values", function () {
    for (const amountIn of ["0", "-1", "1.5", "1e6", ""]) {
      expect(() =>
        parseQuoteQuery(
          new URLSearchParams({
            tokenIn: BASE_USDC_ADDRESS,
            tokenOut: daiAddress,
            amountIn,
            slippage: "50",
            chainId: "8453"
          })
        )
      ).to.throw();
    }
  });

  it("rejects invalid slippage and chain values", function () {
    expect(() =>
      parseQuoteQuery(
        new URLSearchParams({
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: daiAddress,
          amountIn: "1000000",
          slippage: "5001",
          chainId: "8453"
        })
      )
    ).to.throw("slippage must be between 0 and 5000 basis points");

    expect(() =>
      parseQuoteQuery(
        new URLSearchParams({
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: daiAddress,
          amountIn: "1000000",
          slippage: "50",
          chainId: "84532"
        })
      )
    ).to.throw("chainId must be 8453");
  });

  it("accepts configured slippage options and rejects oversized slippage", function () {
    for (const slippage of ["50", "100", "200", "500"]) {
      const query = parseQuoteQuery(
        new URLSearchParams({
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: daiAddress,
          amountIn: "1000000",
          slippage,
          chainId: "8453"
        })
      );

      expect(query.slippageBps).to.equal(Number(slippage));
    }

    expect(() =>
      parseQuoteQuery(
        new URLSearchParams({
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: daiAddress,
          amountIn: "1000000",
          slippage: "5001",
          chainId: "8453"
        })
      )
    ).to.throw("slippage must be between 0 and 5000 basis points");
  });

  it("rejects identical token pairs", function () {
    expect(() =>
      parseQuoteQuery(
        new URLSearchParams({
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: BASE_USDC_ADDRESS,
          amountIn: "1000000",
          slippage: "50",
          chainId: "8453"
        })
      )
    ).to.throw("tokenIn and tokenOut must be different");
  });

  it("uses one universal quote service for USDC to an external token", async function () {
    const service = new QuoteService(
      mockQuoteClient({ amountOut: 123456789n }),
      () => new Date("2026-08-18T00:00:00.000Z"),
      mockRouteService([quoteCandidate({ tokenIn: BASE_USDC_ADDRESS, tokenOut: brettAddress as Address })])
    );

    const quote = await service.getQuote({
      tokenIn: BASE_USDC_ADDRESS,
      tokenOut: brettAddress as Address,
      amountIn: 1_000_000n,
      slippageBps: 50
    });

    expect(quote.amountInRaw).to.equal("1000000");
    expect(quote.amountOutRaw).to.equal("123456789");
    expect(quote.minimumReceivedRaw).to.equal("122839506");
    expect(quote.tokenInDecimals).to.equal(6);
    expect(quote.tokenOutDecimals).to.equal(18);
    expect(quote.route.type).to.equal("direct");
    expect(quote.pool).to.equal(directPool);
    expect(quote.priceImpact).to.equal(null);
  });

  it("uses the same quote path for USDC to a platform token", async function () {
    const service = new QuoteService(
      mockQuoteClient({ amountOut: 10_000_000_000_000_000_000n }),
      () => new Date("2026-08-18T00:00:00.000Z"),
      mockRouteService([quoteCandidate({ tokenIn: BASE_USDC_ADDRESS, tokenOut: v2tAddress as Address, feeTier: 100 })])
    );

    const quote = await service.getQuote({
      tokenIn: BASE_USDC_ADDRESS,
      tokenOut: v2tAddress as Address,
      amountIn: 10_000n,
      slippageBps: 50
    });

    expect(quote.amountInRaw).to.equal("10000");
    expect(quote.amountOutRaw).to.equal("10000000000000000000");
    expect(quote.minimumReceivedRaw).to.equal("9950000000000000000");
    expect(quote.fee).to.equal(100);
    expect(quote.feeTier).to.equal(100);
  });

  it("supports WETH two-hop quotes only through read-only quoter calls", async function () {
    const client = mockQuoteClient({
      amountOut: 777n,
      factoryPools: {
        [poolKey(brettAddress, BASE_WETH_ADDRESS, 500)]: wethPoolA,
        [poolKey(BASE_WETH_ADDRESS, toshiAddress, 3000)]: wethPoolB
      }
    });
    const service = new QuoteService(
      client,
      () => new Date("2026-08-18T00:00:00.000Z"),
      mockRouteService([quoteCandidate({ tokenIn: brettAddress as Address, tokenOut: toshiAddress as Address, poolAddress: null, status: "POOL_NOT_FOUND" })])
    );

    const quote = await service.getQuote({
      tokenIn: brettAddress as Address,
      tokenOut: toshiAddress as Address,
      amountIn: 1000n,
      slippageBps: 50
    });

    expect(quote.route.type).to.equal("two_hop");
    expect(quote.route.tokens).to.deep.equal([brettAddress, BASE_WETH_ADDRESS, toshiAddress]);
    expect(quote.amountOutRaw).to.equal("777");
  });

  it("returns POOL_NOT_FOUND when no direct or WETH route exists", async function () {
    const service = new QuoteService(
      mockQuoteClient(),
      () => new Date("2026-08-18T00:00:00.000Z"),
      mockRouteService([quoteCandidate({ tokenIn: brettAddress as Address, tokenOut: toshiAddress as Address, poolAddress: null, status: "POOL_NOT_FOUND" })])
    );

    try {
      await service.getQuote({
        tokenIn: brettAddress as Address,
        tokenOut: toshiAddress as Address,
        amountIn: 1000n,
        slippageBps: 50
      });
      expect.fail("expected no pool");
    } catch (error) {
      expect(error).to.be.instanceOf(TradingError);
      expect((error as TradingError).code).to.equal("POOL_NOT_FOUND");
    }
  });

  it("returns NO_LIQUIDITY and POOL_UNINITIALIZED without inventing amountOut", async function () {
    for (const status of ["NO_LIQUIDITY", "POOL_UNINITIALIZED"] as const) {
      const service = new QuoteService(
        mockQuoteClient(),
        () => new Date("2026-08-18T00:00:00.000Z"),
        mockRouteService([
          quoteCandidate({
            status,
            liquidity: status === "NO_LIQUIDITY" ? "0" : "1000",
            sqrtPriceX96: status === "POOL_UNINITIALIZED" ? null : "1"
          })
        ])
      );

      try {
        await service.getQuote({
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: brettAddress as Address,
          amountIn: 1000n,
          slippageBps: 50
        });
        expect.fail("expected unavailable quote");
      } catch (error) {
        expect((error as TradingError).code).to.equal(status);
      }
    }
  });

  it("returns TOKEN_DECIMALS_UNAVAILABLE when metadata cannot be read", async function () {
    const service = new QuoteService(
      mockQuoteClient({ decimals: { [brettAddress.toLowerCase()]: null } }),
      () => new Date("2026-08-18T00:00:00.000Z"),
      mockRouteService([quoteCandidate()])
    );

    try {
      await service.getQuote({
        tokenIn: BASE_USDC_ADDRESS,
        tokenOut: brettAddress as Address,
        amountIn: 1000n,
        slippageBps: 50
      });
      expect.fail("expected decimals failure");
    } catch (error) {
      expect((error as TradingError).code).to.equal("TOKEN_DECIMALS_UNAVAILABLE");
    }
  });

  it("rejects wrong quote service chains explicitly", async function () {
    const service = new QuoteService(
      mockQuoteClient({ chainId: 1 }),
      () => new Date("2026-08-18T00:00:00.000Z"),
      mockRouteService([quoteCandidate()])
    );

    try {
      await service.getQuote({
        tokenIn: BASE_USDC_ADDRESS,
        tokenOut: brettAddress as Address,
        amountIn: 1000n,
        slippageBps: 50
      });
      expect.fail("expected wrong chain");
    } catch (error) {
      expect((error as TradingError).code).to.equal("WRONG_CHAIN");
    }
  });

  it("encodes Uniswap V3 direct and two-hop paths", function () {
    const weth = "0x4200000000000000000000000000000000000006";
    const direct = encodeV3Path([BASE_USDC_ADDRESS, daiAddress], [500]);
    const twoHop = encodeV3Path([BASE_USDC_ADDRESS, weth, daiAddress], [500, 3000]);

    expect(direct).to.match(/^0x/);
    expect((direct.length - 2) / 2).to.equal(43);
    expect((twoHop.length - 2) / 2).to.equal(66);
  });

  it("builds exactInputSingle swap calldata from the refreshed direct quote route", function () {
    const quote = {
      tokenIn: BASE_USDC_ADDRESS,
      tokenOut: brettAddress as Address,
      amountIn: "1000000",
      amountOut: "2000000000000000000",
      amountInRaw: "1000000",
      amountOutRaw: "2000000000000000000",
      minimumReceived: "1990000000000000000",
      minimumReceivedRaw: "1990000000000000000",
      priceImpact: null,
      feeTier: 500,
      pool: directPool,
      fee: 500,
      tokenInDecimals: 6,
      tokenOutDecimals: 18,
      slippageBps: 50,
      chainId: TRADING_CHAIN_ID,
      route: {
        type: "direct" as const,
        tokens: [BASE_USDC_ADDRESS, brettAddress as Address],
        feeTiers: [500],
        poolAddresses: [directPool]
      },
      gasEstimate: null,
      quotedAt: "2026-08-18T00:00:00.000Z",
      expiresAt: "2026-08-18T00:00:30.000Z"
    };
    const call = buildSwapRouterCall({ quote, recipient: v2tAddress as Address, deadline: 123n });
    const multicall = decodeFunctionData({ abi: UNISWAP_V3_SWAP_ROUTER_02_ABI, data: call.innerCall });

    expect(call.functionName).to.equal("multicall");
    expect(multicall.functionName).to.equal("exactInputSingle");
    const [params] = multicall.args as readonly [{ tokenIn: Address; tokenOut: Address; fee: number; amountIn: bigint; amountOutMinimum: bigint }];
    expect(params.tokenIn).to.equal(BASE_USDC_ADDRESS);
    expect(params.tokenOut.toLowerCase()).to.equal(brettAddress);
    expect(params.fee).to.equal(500);
    expect(params.amountIn).to.equal(1_000_000n);
    expect(params.amountOutMinimum).to.equal(1_990_000_000_000_000_000n);
  });

  it("builds exactInput swap calldata for WETH two-hop quote routes", function () {
    const quote = {
      tokenIn: brettAddress as Address,
      tokenOut: toshiAddress as Address,
      amountIn: "1000000000000000000",
      amountOut: "500000000000000000",
      amountInRaw: "1000000000000000000",
      amountOutRaw: "500000000000000000",
      minimumReceived: "497500000000000000",
      minimumReceivedRaw: "497500000000000000",
      priceImpact: null,
      feeTier: 500,
      pool: wethPoolA,
      fee: 500,
      tokenInDecimals: 18,
      tokenOutDecimals: 18,
      slippageBps: 50,
      chainId: TRADING_CHAIN_ID,
      route: {
        type: "two_hop" as const,
        tokens: [brettAddress as Address, BASE_WETH_ADDRESS, toshiAddress as Address],
        feeTiers: [500, 3000],
        poolAddresses: [wethPoolA, wethPoolB]
      },
      gasEstimate: null,
      quotedAt: "2026-08-18T00:00:00.000Z",
      expiresAt: "2026-08-18T00:00:30.000Z"
    };
    const call = buildSwapRouterCall({ quote, recipient: v2tAddress as Address, deadline: 123n });
    const multicall = decodeFunctionData({ abi: UNISWAP_V3_SWAP_ROUTER_02_ABI, data: call.innerCall });

    expect(multicall.functionName).to.equal("exactInput");
    const [params] = multicall.args as readonly [{ path: Hex; amountIn: bigint; amountOutMinimum: bigint }];
    expect(params.path).to.equal(encodeV3Path([brettAddress as Address, BASE_WETH_ADDRESS, toshiAddress as Address], [500, 3000]));
    expect(params.amountIn).to.equal(1_000_000_000_000_000_000n);
    expect(params.amountOutMinimum).to.equal(497_500_000_000_000_000n);
  });

  it("classifies RPC provider failures", function () {
    expect(classifyRpcError(new Error("too many requests")).code).to.equal("RPC_RATE_LIMITED");
    expect(classifyRpcError(new Error("request timed out")).code).to.equal("RPC_TIMEOUT");
    expect(classifyRpcError(new Error("fetch failed")).code).to.equal("RPC_UNAVAILABLE");
    expect(classifyRpcError(new Error("execution reverted")).code).to.equal("QUOTE_REVERTED");
  });

  it("times out slow RPC operations", async function () {
    try {
      await withRpcTimeout(new Promise((resolve) => setTimeout(resolve, 50)), 1);
      expect.fail("Expected timeout");
    } catch (error) {
      expect(classifyRpcError(error).code).to.equal("RPC_TIMEOUT");
    }
  });

  it("returns safe RPC health errors without provider details", async function () {
    const originalRpcUrl = process.env.BASE_MAINNET_RPC_URL;
    delete process.env.BASE_MAINNET_RPC_URL;

    try {
      const health = await checkBaseRpcHealth();
      expect(health.ok).to.equal(false);
      expect(health.chainId).to.equal(TRADING_CHAIN_ID);
      expect(health.error).to.equal("QUOTE_FAILED");
    } finally {
      if (originalRpcUrl) {
        process.env.BASE_MAINNET_RPC_URL = originalRpcUrl;
      }
    }
  });

  it("classifies allowance as sufficient, insufficient, or unknown", function () {
    expect(getAllowanceStatus(100n, 100n)).to.equal("sufficient");
    expect(getAllowanceStatus(99n, 100n)).to.equal("insufficient");
    expect(getAllowanceStatus(undefined, 100n)).to.equal("unknown");
    expect(getAllowanceStatus(100n, 0n)).to.equal("unknown");
  });

  it("validates trade amount against wallet balance with bigint values", function () {
    expect(isAmountWithinBalance(100n, 100n)).to.equal(true);
    expect(isAmountWithinBalance(99n, 100n)).to.equal(true);
    expect(isAmountWithinBalance(101n, 100n)).to.equal(false);
    expect(isAmountWithinBalance(0n, 100n)).to.equal(false);
    expect(isAmountWithinBalance(null, 100n)).to.equal(false);
    expect(isAmountWithinBalance(100n, undefined)).to.equal(false);
  });

  it("returns user-facing quote error messages by code", function () {
    expect(getQuoteErrorMessage("RPC_RATE_LIMITED")).to.include("RPC_RATE_LIMITED");
    expect(getQuoteErrorMessage("RPC_UNAVAILABLE")).to.include("temporarily unavailable");
    expect(getQuoteErrorMessage("RPC_TIMEOUT")).to.include("timed out");
    expect(getQuoteErrorMessage("NO_LIQUIDITY")).to.include("No sufficient Uniswap V3 liquidity");
    expect(getQuoteErrorMessage("INVALID_TOKEN")).to.include("INVALID_TOKEN");
    expect(getQuoteErrorMessage("INVALID_AMOUNT")).to.include("greater than 0");
    expect(getQuoteErrorMessage("SOMETHING_ELSE", "Provider returned a bad response")).to.equal("UNKNOWN_ERROR: Provider returned a bad response");
  });

  it("builds finite swap deadlines and detects expired deadlines", function () {
    const deadline = getSwapDeadline(1_000, 300);

    expect(deadline).to.equal(1_300n);
    expect(isDeadlineExpired(deadline, 1_299)).to.equal(false);
    expect(isDeadlineExpired(deadline, 1_300)).to.equal(true);
  });

  it("marks write and quote pending states as non-repeatable", function () {
    for (const status of ["quoting", "approving", "approval_confirming", "swap_simulating", "waiting_wallet", "swap_submitted", "swap_confirming"]) {
      expect(isWritePending(status)).to.equal(true);
    }

    for (const status of ["idle", "quote_ready", "approval_required", "ready_to_swap", "success", "rejected", "failed"]) {
      expect(isWritePending(status)).to.equal(false);
    }
  });
});
