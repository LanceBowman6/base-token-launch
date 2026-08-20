import type { Address } from "viem";

export type TradingRouteType = "direct" | "two_hop";

export type QuoteRoute = {
  type: TradingRouteType;
  tokens: Address[];
  feeTiers: number[];
  poolAddresses: Address[];
};

export type TradingQuote = {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: string;
  amountOut: string;
  amountInRaw: string;
  amountOutRaw: string;
  minimumReceived: string;
  minimumReceivedRaw: string;
  priceImpact: string | null;
  feeTier: number;
  pool: Address;
  fee: number;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  slippageBps: number;
  chainId: number;
  route: QuoteRoute;
  gasEstimate: string | null;
  quotedAt: string;
  expiresAt: string;
};

export class TradingError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "TRADING_ERROR"
  ) {
    super(message);
    this.name = "TradingError";
  }
}
