import { getAddress, isAddress, type Address } from "viem";
import { MAX_SLIPPAGE_BPS, TRADING_CHAIN_ID } from "./constants";
import { TradingError } from "./types";

export type QuoteQuery = {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  slippageBps: number;
  chainId: number;
};

export function parseQuoteQuery(searchParams: URLSearchParams): QuoteQuery {
  const tokenIn = parseAddress(searchParams.get("tokenIn"), "tokenIn");
  const tokenOut = parseAddress(searchParams.get("tokenOut"), "tokenOut");
  const amountIn = parseAmountIn(searchParams.get("amountIn"));
  const chainId = parseChainId(searchParams.get("chainId"));
  const slippageBps = parseSlippage(searchParams.get("slippage"));

  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
    throw new TradingError("tokenIn and tokenOut must be different", 400, "SAME_TOKEN");
  }

  if (chainId !== TRADING_CHAIN_ID) {
    throw new TradingError("chainId must be 8453", 400, "WRONG_CHAIN");
  }

  return {
    tokenIn,
    tokenOut,
    amountIn,
    slippageBps,
    chainId
  };
}

function parseAddress(value: string | null, field: string) {
  if (!value || !isAddress(value)) {
    throw new TradingError(`${field} must be a valid Ethereum address`, 400, "INVALID_TOKEN");
  }

  return getAddress(value);
}

function parseAmountIn(value: string | null) {
  if (!value || !/^\d+$/.test(value)) {
    throw new TradingError("amountIn must be a positive integer in raw units", 400, "INVALID_AMOUNT");
  }

  const parsed = BigInt(value);
  if (parsed <= 0n) {
    throw new TradingError("amountIn must be greater than 0", 400, "INVALID_AMOUNT");
  }

  return parsed;
}

function parseChainId(value: string | null) {
  if (!value || !/^\d+$/.test(value)) {
    throw new TradingError("chainId must be 8453", 400, "INVALID_CHAIN");
  }

  return Number(value);
}

function parseSlippage(value: string | null) {
  const raw = value || "50";
  if (!/^\d+$/.test(raw)) {
    throw new TradingError("slippage must be a positive integer in basis points", 400, "INVALID_SLIPPAGE");
  }

  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_SLIPPAGE_BPS) {
    throw new TradingError("slippage must be between 0 and 5000 basis points", 400, "INVALID_SLIPPAGE");
  }

  return parsed;
}
