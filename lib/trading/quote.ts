import { zeroAddress, type Address, type Hex } from "viem";
import { concat, numberToHex, padHex } from "viem";
import { getBaseMainnetClient } from "../baseMainnetClient";
import { MarketDataError } from "../market-data/types";
import { MarketRouteService, type TradablePoolCandidate } from "../market-data/routeSelection";
import {
  ERC20_TRADING_ABI,
  UNISWAP_V3_FACTORY_ABI,
  UNISWAP_V3_POOL_ABI,
  UNISWAP_V3_QUOTER_V2_ABI,
  UNISWAP_V3_QUOTER_V2_PATH_ABI
} from "./abis";
import {
  BASE_WETH_ADDRESS,
  QUOTE_TTL_SECONDS,
  TRADING_CHAIN_ID,
  UNISWAP_V3_FACTORY_ADDRESS,
  UNISWAP_V3_FEE_TIERS,
  UNISWAP_V3_QUOTER_V2_ADDRESS
} from "./constants";
import { classifyRpcError, withRpcRetry, withRpcTimeout } from "./rpc";
import { TradingError, type TradingQuote } from "./types";

export class QuoteService {
  constructor(
    private readonly client = getBaseMainnetClient(),
    private readonly now = () => new Date(),
    private readonly routeService = new MarketRouteService(client)
  ) {}

  async getQuote({
    tokenIn,
    tokenOut,
    amountIn,
    slippageBps
  }: {
    tokenIn: Address;
    tokenOut: Address;
    amountIn: bigint;
    slippageBps: number;
  }): Promise<TradingQuote> {
    const [chainId, tokenInDecimals, tokenOutDecimals] = await Promise.all([
      withRpcTimeout(this.client.getChainId()),
      this.readTokenDecimals(tokenIn),
      this.readTokenDecimals(tokenOut)
    ]);

    if (Number(chainId) !== TRADING_CHAIN_ID) {
      throw new TradingError("chainId must be 8453", 400, "WRONG_CHAIN");
    }

    const quotes: QuoteCandidate[] = [];
    let routeCandidates: TradablePoolCandidate[];
    try {
      const market = await withRpcRetry(() => this.routeService.getTradableMarket({ tokenIn, tokenOut }));
      routeCandidates = market.candidates;
    } catch (error) {
      throw normalizeRouteError(error);
    }

    const directPools = routeCandidates.filter(
      (candidate) =>
        candidate.exists &&
        candidate.poolAddress &&
        routePairMatches(candidate, tokenIn, tokenOut)
    );
    const directStatus = classifyCandidateStatus(directPools.length ? directPools : routeCandidates);

    for (const pool of directPools.filter((candidate) => candidate.tradable)) {
      const quote = await this.quoteSinglePool({
        tokenIn,
        tokenOut,
        amountIn,
        fee: pool.feeTier,
        poolAddress: pool.poolAddress as Address
      });

      if (quote) {
        quotes.push(quote);
      }
    }

    if (
      quotes.length === 0 &&
      tokenIn.toLowerCase() !== BASE_WETH_ADDRESS.toLowerCase() &&
      tokenOut.toLowerCase() !== BASE_WETH_ADDRESS.toLowerCase()
    ) {
      let firstHopPools: Awaited<ReturnType<QuoteService["findVerifiedPools"]>>;
      let secondHopPools: Awaited<ReturnType<QuoteService["findVerifiedPools"]>>;
      try {
        [firstHopPools, secondHopPools] = await withRpcRetry(() => Promise.all([
          this.findVerifiedPools(tokenIn, BASE_WETH_ADDRESS),
          this.findVerifiedPools(BASE_WETH_ADDRESS, tokenOut)
        ]));
      } catch (error) {
        throwIfRpcError(error);
        firstHopPools = [];
        secondHopPools = [];
      }

      for (const firstHop of firstHopPools) {
        for (const secondHop of secondHopPools) {
          const quote = await this.quotePath({
            tokenIn,
            tokenOut,
            amountIn,
            feeTiers: [firstHop.fee, secondHop.fee],
            poolAddresses: [firstHop.address, secondHop.address]
          });

          if (quote) {
            quotes.push(quote);
          }
        }
      }
    }

    const best = quotes.sort((left, right) => (right.amountOut > left.amountOut ? 1 : right.amountOut < left.amountOut ? -1 : 0))[0];
    if (!best) {
      throw quoteUnavailableError(directStatus);
    }

    const quotedAt = this.now();
    const expiresAt = new Date(quotedAt.getTime() + QUOTE_TTL_SECONDS * 1000);
    const minimumReceived = best.amountOut - (best.amountOut * BigInt(slippageBps)) / 10000n;
    const amountInRaw = amountIn.toString();
    const amountOutRaw = best.amountOut.toString();
    const minimumReceivedRaw = minimumReceived.toString();

    return {
      tokenIn,
      tokenOut,
      amountIn: amountInRaw,
      amountOut: amountOutRaw,
      amountInRaw,
      amountOutRaw,
      minimumReceived: minimumReceivedRaw,
      minimumReceivedRaw,
      priceImpact: null,
      feeTier: best.fee,
      pool: best.poolAddresses[0],
      fee: best.fee,
      tokenInDecimals,
      tokenOutDecimals,
      slippageBps,
      chainId: TRADING_CHAIN_ID,
      route: {
        type: best.routeType,
        tokens: best.tokens,
        feeTiers: best.feeTiers,
        poolAddresses: best.poolAddresses
      },
      gasEstimate: best.gasEstimate?.toString() || null,
      quotedAt: quotedAt.toISOString(),
      expiresAt: expiresAt.toISOString()
    };
  }

  private async readTokenDecimals(token: Address) {
    try {
      const decimals = await withRpcTimeout(this.client.readContract({
        address: token,
        abi: ERC20_TRADING_ABI,
        functionName: "decimals"
      }));

      const parsed = Number(decimals);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 255) {
        throw new TradingError("Token decimals unavailable.", 400, "TOKEN_DECIMALS_UNAVAILABLE");
      }

      return parsed;
    } catch (error) {
      const classified = classifyRpcError(error);
      if (classified.code.startsWith("RPC_")) {
        throw classified;
      }

      throw new TradingError("Token decimals unavailable.", 400, "TOKEN_DECIMALS_UNAVAILABLE");
    }
  }

  private async findVerifiedPools(tokenIn: Address, tokenOut: Address) {
    const results = [];

    for (const fee of UNISWAP_V3_FEE_TIERS) {
      try {
        const poolAddress = await withRpcTimeout(this.client.readContract({
          address: UNISWAP_V3_FACTORY_ADDRESS,
          abi: UNISWAP_V3_FACTORY_ABI,
          functionName: "getPool",
          args: [tokenIn, tokenOut, fee]
        }));

        if (poolAddress === zeroAddress) {
          continue;
        }

        const [token0, token1, poolFee, liquidity, slot0] = await withRpcTimeout(this.client.multicall({
          allowFailure: false,
          contracts: [
            {
              address: poolAddress,
              abi: UNISWAP_V3_POOL_ABI,
              functionName: "token0"
            },
            {
              address: poolAddress,
              abi: UNISWAP_V3_POOL_ABI,
              functionName: "token1"
            },
            {
              address: poolAddress,
              abi: UNISWAP_V3_POOL_ABI,
              functionName: "fee"
            },
            {
              address: poolAddress,
              abi: UNISWAP_V3_POOL_ABI,
              functionName: "liquidity"
            },
            {
              address: poolAddress,
              abi: UNISWAP_V3_POOL_ABI,
              functionName: "slot0"
            }
          ]
        }));
        const tokenPairMatches =
          (token0.toLowerCase() === tokenIn.toLowerCase() && token1.toLowerCase() === tokenOut.toLowerCase()) ||
          (token0.toLowerCase() === tokenOut.toLowerCase() && token1.toLowerCase() === tokenIn.toLowerCase());
        const sqrtPriceX96 = Array.isArray(slot0) ? slot0[0] : 0n;

        if (tokenPairMatches && Number(poolFee) === fee && liquidity > 0n && sqrtPriceX96 > 0n) {
          results.push({
            address: poolAddress,
            fee,
            liquidity
          });
        }
      } catch (error) {
        throwIfRpcError(error);
        continue;
      }
    }

    return results.sort((left, right) => (right.liquidity > left.liquidity ? 1 : right.liquidity < left.liquidity ? -1 : 0));
  }

  private async quoteSinglePool({
    tokenIn,
    tokenOut,
    amountIn,
    fee,
    poolAddress
  }: {
    tokenIn: Address;
    tokenOut: Address;
    amountIn: bigint;
    fee: number;
    poolAddress: Address;
  }) {
    try {
      const { result } = await withRpcTimeout(this.client.simulateContract({
        address: UNISWAP_V3_QUOTER_V2_ADDRESS,
        abi: UNISWAP_V3_QUOTER_V2_ABI,
        functionName: "quoteExactInputSingle",
        args: [
          {
            tokenIn,
            tokenOut,
            amountIn,
            fee,
            sqrtPriceLimitX96: 0n
          }
        ]
      }));
      const [amountOut, , , gasEstimate] = result;

      if (amountOut <= 0n) {
        return null;
      }

      return {
        amountOut,
        gasEstimate,
        fee,
        routeType: "direct" as const,
        tokens: [tokenIn, tokenOut],
        feeTiers: [fee],
        poolAddresses: [poolAddress]
      };
    } catch (error) {
      throwIfRpcError(error);
      return null;
    }
  }

  private async quotePath({
    tokenIn,
    tokenOut,
    amountIn,
    feeTiers,
    poolAddresses
  }: {
    tokenIn: Address;
    tokenOut: Address;
    amountIn: bigint;
    feeTiers: [number, number];
    poolAddresses: [Address, Address];
  }) {
    try {
      const path = encodeV3Path([tokenIn, BASE_WETH_ADDRESS, tokenOut], feeTiers);
      const { result } = await withRpcTimeout(this.client.simulateContract({
        address: UNISWAP_V3_QUOTER_V2_ADDRESS,
        abi: UNISWAP_V3_QUOTER_V2_PATH_ABI,
        functionName: "quoteExactInput",
        args: [path, amountIn]
      }));
      const [amountOut, , , gasEstimate] = result;

      if (amountOut <= 0n) {
        return null;
      }

      return {
        amountOut,
        gasEstimate,
        fee: feeTiers[0],
        routeType: "two_hop" as const,
        tokens: [tokenIn, BASE_WETH_ADDRESS, tokenOut],
        feeTiers,
        poolAddresses
      };
    } catch (error) {
      throwIfRpcError(error);
      return null;
    }
  }
}

export function getQuoteService() {
  return new QuoteService();
}

export function encodeV3Path(tokens: Address[], feeTiers: number[]) {
  if (tokens.length !== feeTiers.length + 1) {
    throw new TradingError("Invalid route path.", 400, "INVALID_ROUTE");
  }

  const parts: Hex[] = [];
  for (let index = 0; index < feeTiers.length; index += 1) {
    parts.push(tokens[index]);
    parts.push(padHex(numberToHex(feeTiers[index]), { size: 3 }));
  }
  parts.push(tokens[tokens.length - 1]);

  return concat(parts);
}

function throwIfRpcError(error: unknown) {
  const classified = classifyRpcError(error);
  if (classified.code.startsWith("RPC_")) {
    throw classified;
  }
}

type QuoteCandidate = {
  amountOut: bigint;
  gasEstimate: bigint | null;
  fee: number;
  routeType: "direct" | "two_hop";
  tokens: Address[];
  feeTiers: number[];
  poolAddresses: Address[];
};

function routePairMatches(candidate: TradablePoolCandidate, tokenIn: Address, tokenOut: Address) {
  const left = tokenIn.toLowerCase();
  const right = tokenOut.toLowerCase();
  return (
    (candidate.token0Address?.toLowerCase() === left && candidate.token1Address?.toLowerCase() === right) ||
    (candidate.token0Address?.toLowerCase() === right && candidate.token1Address?.toLowerCase() === left)
  );
}

function classifyCandidateStatus(candidates: TradablePoolCandidate[]) {
  if (candidates.some((candidate) => candidate.status === "TRADABLE")) {
    return "TRADABLE";
  }

  if (candidates.some((candidate) => candidate.status === "NO_LIQUIDITY")) {
    return "NO_LIQUIDITY";
  }

  if (candidates.some((candidate) => candidate.status === "POOL_UNINITIALIZED")) {
    return "POOL_UNINITIALIZED";
  }

  if (candidates.some((candidate) => candidate.status === "RPC_UNAVAILABLE")) {
    return "RPC_UNAVAILABLE";
  }

  return "POOL_NOT_FOUND";
}

function quoteUnavailableError(status: string) {
  if (status === "POOL_NOT_FOUND") {
    return new TradingError("No Uniswap V3 pool was found for this pair.", 404, "POOL_NOT_FOUND");
  }

  if (status === "POOL_UNINITIALIZED") {
    return new TradingError("Uniswap V3 pool is not initialized.", 409, "POOL_UNINITIALIZED");
  }

  if (status === "NO_LIQUIDITY") {
    return new TradingError("No sufficient Uniswap V3 liquidity was found.", 404, "NO_LIQUIDITY");
  }

  if (status === "RPC_UNAVAILABLE") {
    return new TradingError("RPC provider is unavailable.", 502, "RPC_UNAVAILABLE");
  }

  return new TradingError("Quote unavailable for this route.", 502, "QUOTE_UNAVAILABLE");
}

function normalizeRouteError(error: unknown) {
  if (error instanceof MarketDataError) {
    if (error.code === "INVALID_ADDRESS") {
      return new TradingError("Token address is invalid.", 400, "INVALID_TOKEN");
    }

    if (error.code === "INVALID_CHAIN") {
      return new TradingError("chainId must be 8453", 400, "WRONG_CHAIN");
    }
  }

  return classifyRpcError(error);
}
