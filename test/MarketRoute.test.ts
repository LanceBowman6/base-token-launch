import { expect } from "chai";
import { zeroAddress, type Address } from "viem";
import {
  compareCandidates,
  MarketRouteService,
  selectBestPool,
  type TradablePoolCandidate
} from "../lib/market-data/routeSelection";
import { MarketDataError } from "../lib/market-data/types";
import { BASE_USDC_ADDRESS, BASE_WETH_ADDRESS, UNISWAP_V3_FACTORY_ADDRESS } from "../lib/trading/constants";

const tokenAddress = "0x636f717ff8a9504258827d485f760da410b31c1b";
const usdcAddress = BASE_USDC_ADDRESS.toLowerCase();
const wethAddress = BASE_WETH_ADDRESS.toLowerCase();
const usdcPool100 = "0x1111111111111111111111111111111111111111";
const usdcPool500 = "0x2222222222222222222222222222222222222222";
const wethPool3000 = "0x3333333333333333333333333333333333333333";
const wethUsdcPool500 = "0x4444444444444444444444444444444444444444";

type PoolFixture = {
  token0: string;
  token1: string;
  fee: number;
  liquidity: bigint;
  sqrtPriceX96: bigint;
  tick: number;
};

function candidate(overrides: Partial<TradablePoolCandidate> = {}): TradablePoolCandidate {
  return {
    poolAddress: usdcPool500,
    token0Address: tokenAddress,
    token1Address: usdcAddress,
    feeTier: 500,
    quoteToken: "USDC",
    quoteTokenAddress: usdcAddress,
    baseTokenAddress: tokenAddress,
    liquidity: "1000",
    sqrtPriceX96: "79228162514264337593543950336",
    tick: 0,
    price: "1000000000000000000",
    exists: true,
    initialized: true,
    tradable: true,
    status: "TRADABLE",
    errorCode: null,
    ...overrides
  };
}

function mockClient({
  chainId = 8453,
  pools = {},
  failRead = false
}: {
  chainId?: number;
  pools?: Record<string, PoolFixture>;
  failRead?: boolean;
}) {
  return {
    getChainId: async () => chainId,
    readContract: async ({ address, functionName, args }: { address: Address; functionName: string; args?: unknown[] }) => {
      if (failRead) {
        throw new Error("RPC unavailable");
      }

      if (address.toLowerCase() === UNISWAP_V3_FACTORY_ADDRESS.toLowerCase() && functionName === "getPool") {
        const [tokenA, tokenB, fee] = args as [string, string, number];
        const key = poolKey(tokenA, tokenB, fee);
        return (Object.entries(pools).find(([fixtureKey]) => fixtureKey === key)?.[0].split(":")[0] || zeroAddress) as Address;
      }

      throw new Error(`unsupported read ${functionName}`);
    },
    multicall: async ({ contracts }: { contracts: Array<{ address: Address; functionName: string }> }) => {
      if (failRead) {
        throw new Error("RPC unavailable");
      }

      const pool = Object.entries(pools).find(([key]) => key.startsWith(`${contracts[0].address.toLowerCase()}:`))?.[1];
      if (!pool) {
        throw new Error("pool missing");
      }

      return contracts.map((contract) => {
        if (contract.functionName === "token0") return pool.token0;
        if (contract.functionName === "token1") return pool.token1;
        if (contract.functionName === "fee") return pool.fee;
        if (contract.functionName === "liquidity") return pool.liquidity;
        if (contract.functionName === "slot0") return [pool.sqrtPriceX96, pool.tick, 0, 0, 0, 0, true];
        throw new Error(`unsupported multicall ${contract.functionName}`);
      });
    }
  } as unknown as ConstructorParameters<typeof MarketRouteService>[0];
}

function poolKey(tokenA: string, tokenB: string, fee: number) {
  const [left, right] = [tokenA.toLowerCase(), tokenB.toLowerCase()].sort();
  const poolAddress =
    left === wethAddress && right === usdcAddress && fee === 500
      ? wethUsdcPool500
      : fee === 100
        ? usdcPool100
        : fee === 500
          ? usdcPool500
          : fee === 3000
            ? wethPool3000
            : zeroAddress;

  return `${poolAddress}:${left}:${right}:${fee}`;
}

describe("Tradable market route selection", function () {
  it("returns multiple Uniswap V3 pool candidates across quote tokens and fee tiers", async function () {
    const service = new MarketRouteService(mockClient({
      pools: {
        [poolKey(tokenAddress, usdcAddress, 100)]: {
          token0: tokenAddress,
          token1: usdcAddress,
          fee: 100,
          liquidity: 10n,
          sqrtPriceX96: 1n,
          tick: -1
        },
        [poolKey(tokenAddress, usdcAddress, 500)]: {
          token0: tokenAddress,
          token1: usdcAddress,
          fee: 500,
          liquidity: 100n,
          sqrtPriceX96: 2n,
          tick: 1
        },
        [poolKey(tokenAddress, wethAddress, 3000)]: {
          token0: tokenAddress,
          token1: wethAddress,
          fee: 3000,
          liquidity: 200n,
          sqrtPriceX96: 3n,
          tick: 2
        }
      }
    }));

    const result = await service.getTokenMarkets(tokenAddress);

    expect(result.chainId).to.equal(8453);
    expect(result.candidates).to.have.length(8);
    expect(result.candidates.filter((pool) => pool.exists)).to.have.length(3);
    expect(result.candidates.filter((pool) => pool.tradable)).to.have.length(3);
  });

  it("marks zero-liquidity pools as existing but not tradable", async function () {
    const service = new MarketRouteService(mockClient({
      pools: {
        [poolKey(tokenAddress, usdcAddress, 500)]: {
          token0: tokenAddress,
          token1: usdcAddress,
          fee: 500,
          liquidity: 0n,
          sqrtPriceX96: 2n,
          tick: 1
        }
      }
    }));

    const result = await service.getTokenMarkets(tokenAddress);
    const pool = result.candidates.find((candidate) => candidate.poolAddress === usdcPool500);

    expect(pool?.exists).to.equal(true);
    expect(pool?.tradable).to.equal(false);
    expect(pool?.status).to.equal("NO_LIQUIDITY");
    expect(result.tradable).to.equal(false);
  });

  it("marks initialized pools with liquidity as tradable", async function () {
    const service = new MarketRouteService(mockClient({
      pools: {
        [poolKey(tokenAddress, usdcAddress, 500)]: {
          token0: tokenAddress,
          token1: usdcAddress,
          fee: 500,
          liquidity: 1n,
          sqrtPriceX96: 2n,
          tick: 1
        }
      }
    }));

    const result = await service.getTokenMarkets(tokenAddress);

    expect(result.bestPool?.status).to.equal("TRADABLE");
    expect(result.tradable).to.equal(true);
  });

  it("marks token markets tradable through WETH when direct USDC pool is missing", async function () {
    const service = new MarketRouteService(mockClient({
      pools: {
        [poolKey(tokenAddress, wethAddress, 3000)]: {
          token0: tokenAddress,
          token1: wethAddress,
          fee: 3000,
          liquidity: 200n,
          sqrtPriceX96: 3n,
          tick: 2
        },
        [poolKey(wethAddress, usdcAddress, 500)]: {
          token0: wethAddress,
          token1: usdcAddress,
          fee: 500,
          liquidity: 300n,
          sqrtPriceX96: 4n,
          tick: 3
        }
      }
    }));

    const result = await service.getTokenMarkets(tokenAddress);

    expect(result.tradable).to.equal(true);
    expect(result.bestRoute?.type).to.equal("two_hop");
    expect(result.bestRoute?.tokens).to.deep.equal([tokenAddress, wethAddress, usdcAddress]);
    expect(result.bestRoute?.poolAddresses).to.deep.equal([wethPool3000, wethUsdcPool500]);
  });

  it("sorts tradable USDC pools by liquidity before fee preference", function () {
    const sorted = [
      candidate(),
      candidate({ poolAddress: wethPool3000, quoteToken: "WETH", quoteTokenAddress: wethAddress, feeTier: 3000, liquidity: "999999" }),
      candidate({ poolAddress: usdcPool100, feeTier: 100, liquidity: "10" })
    ].sort(compareCandidates);

    expect(sorted[0].quoteToken).to.equal("USDC");
    expect(sorted[0].poolAddress).to.equal(usdcPool500);
    expect(selectBestPool(sorted)?.quoteToken).to.equal("USDC");
  });

  it("returns no-pool candidates without throwing", async function () {
    const service = new MarketRouteService(mockClient({ pools: {} }));
    const result = await service.getTokenMarkets(tokenAddress);

    expect(result.candidates.every((pool) => pool.exists === false)).to.equal(true);
    expect(result.tradable).to.equal(false);
  });

  it("classifies RPC failures without inventing zero liquidity", async function () {
    const service = new MarketRouteService(mockClient({ failRead: true }));
    const result = await service.getTokenMarkets(tokenAddress);

    expect(result.candidates.every((pool) => pool.status === "RPC_UNAVAILABLE")).to.equal(true);
    expect(result.candidates.every((pool) => pool.liquidity === null)).to.equal(true);
  });

  it("rejects invalid token addresses", async function () {
    const service = new MarketRouteService(mockClient({}));

    try {
      await service.getTokenMarkets("not-address");
      expect.fail("expected invalid address");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).code).to.equal("INVALID_ADDRESS");
    }
  });

  it("rejects non-Base chain ids", async function () {
    const service = new MarketRouteService(mockClient({ chainId: 1 }));

    try {
      await service.getTokenMarkets(tokenAddress);
      expect.fail("expected wrong chain");
    } catch (error) {
      expect(error).to.be.instanceOf(MarketDataError);
      expect((error as MarketDataError).code).to.equal("INVALID_CHAIN");
    }
  });
});
