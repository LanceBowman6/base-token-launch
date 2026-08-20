import { concat, encodeFunctionData, numberToHex, padHex, type Address, type Hex } from "viem";
import { UNISWAP_V3_SWAP_ROUTER_02_ABI } from "./abis";
import { SWAP_DEADLINE_SECONDS } from "./constants";
import type { TradingQuote } from "./types";

export type AllowanceStatus = "sufficient" | "insufficient" | "unknown";
export type TradingQuoteErrorCode =
  | "RPC_RATE_LIMITED"
  | "RPC_UNAVAILABLE"
  | "RPC_TIMEOUT"
  | "POOL_NOT_FOUND"
  | "POOL_UNINITIALIZED"
  | "NO_LIQUIDITY"
  | "INVALID_TOKEN"
  | "INVALID_AMOUNT"
  | "INSUFFICIENT_BALANCE"
  | "INSUFFICIENT_ALLOWANCE"
  | "SAME_TOKEN"
  | "WRONG_CHAIN"
  | "TOKEN_DECIMALS_UNAVAILABLE"
  | "QUOTE_UNAVAILABLE"
  | "QUOTE_REVERTED"
  | "SWAP_SIMULATION_FAILED"
  | "SWAP_REVERTED"
  | "TRANSACTION_FAILED"
  | "USER_REJECTED"
  | "UNKNOWN_ERROR";

export function getSwapDeadline(nowSeconds = Math.floor(Date.now() / 1000), ttlSeconds = SWAP_DEADLINE_SECONDS) {
  if (!Number.isInteger(nowSeconds) || nowSeconds <= 0) {
    throw new Error("nowSeconds must be a positive integer");
  }

  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error("ttlSeconds must be a positive integer");
  }

  return BigInt(nowSeconds + ttlSeconds);
}

export function isDeadlineExpired(deadline: bigint, nowSeconds = Math.floor(Date.now() / 1000)) {
  return deadline <= BigInt(nowSeconds);
}

export function getAllowanceStatus(allowance: bigint | undefined, amountIn: bigint | null | undefined): AllowanceStatus {
  if (typeof allowance !== "bigint" || typeof amountIn !== "bigint" || amountIn <= 0n) {
    return "unknown";
  }

  return allowance >= amountIn ? "sufficient" : "insufficient";
}

export function buildSwapRouterCall({
  quote,
  recipient,
  deadline
}: {
  quote: TradingQuote;
  recipient: Address;
  deadline: bigint;
}) {
  const innerCall =
    quote.route.type === "direct"
      ? encodeFunctionData({
          abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
          functionName: "exactInputSingle",
          args: [
            {
              tokenIn: quote.tokenIn,
              tokenOut: quote.tokenOut,
              fee: quote.feeTier,
              recipient,
              amountIn: BigInt(quote.amountInRaw),
              amountOutMinimum: BigInt(quote.minimumReceivedRaw),
              sqrtPriceLimitX96: 0n
            }
          ]
        })
      : encodeFunctionData({
          abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
          functionName: "exactInput",
          args: [
            {
              path: encodeV3Path(quote.route.tokens, quote.route.feeTiers),
              recipient,
              amountIn: BigInt(quote.amountInRaw),
              amountOutMinimum: BigInt(quote.minimumReceivedRaw)
            }
          ]
        });

  return {
    functionName: "multicall" as const,
    args: [deadline, [innerCall]] as const,
    innerCall
  };
}

export function encodeV3Path(tokens: Address[], feeTiers: number[]) {
  if (tokens.length !== feeTiers.length + 1) {
    throw new Error("Invalid route path.");
  }

  const parts: Hex[] = [];
  for (let index = 0; index < feeTiers.length; index += 1) {
    parts.push(tokens[index]);
    parts.push(padHex(numberToHex(feeTiers[index]), { size: 3 }));
  }
  parts.push(tokens[tokens.length - 1]);

  return concat(parts);
}

export function isAmountWithinBalance(amountIn: bigint | null | undefined, balance: bigint | undefined) {
  if (typeof amountIn !== "bigint" || amountIn <= 0n || typeof balance !== "bigint") {
    return false;
  }

  return amountIn <= balance;
}

export function getQuoteErrorMessage(code?: string, fallback = "Quote failed.") {
  switch (code) {
    case "RPC_RATE_LIMITED":
      return "RPC_RATE_LIMITED: Base Mainnet RPC is temporarily rate limited.";
    case "RPC_UNAVAILABLE":
      return "RPC_UNAVAILABLE: Base Mainnet RPC is temporarily unavailable.";
    case "RPC_TIMEOUT":
      return "RPC_TIMEOUT: Base Mainnet RPC request timed out.";
    case "POOL_NOT_FOUND":
      return "POOL_NOT_FOUND: No Uniswap V3 pool was found for this pair.";
    case "POOL_UNINITIALIZED":
      return "POOL_UNINITIALIZED: The Uniswap V3 pool exists but is not initialized.";
    case "NO_LIQUIDITY":
      return "NO_LIQUIDITY: No sufficient Uniswap V3 liquidity was found.";
    case "INVALID_TOKEN":
      return "INVALID_TOKEN: Token address is invalid.";
    case "INVALID_AMOUNT":
      return "INVALID_AMOUNT: Enter a valid amount greater than 0.";
    case "INSUFFICIENT_BALANCE":
      return "INSUFFICIENT_BALANCE: Amount exceeds your wallet balance.";
    case "INSUFFICIENT_ALLOWANCE":
      return "INSUFFICIENT_ALLOWANCE: Approval is required before swap.";
    case "SAME_TOKEN":
      return "SAME_TOKEN: Choose two different tokens.";
    case "WRONG_CHAIN":
      return "WRONG_CHAIN: Quotes are only supported on Base Mainnet.";
    case "TOKEN_DECIMALS_UNAVAILABLE":
      return "TOKEN_DECIMALS_UNAVAILABLE: Token decimals could not be read.";
    case "QUOTE_UNAVAILABLE":
      return "QUOTE_UNAVAILABLE: No executable quote is available for this route.";
    case "QUOTE_REVERTED":
      return "QUOTE_REVERTED: The Uniswap V3 quote reverted for this route.";
    case "SWAP_SIMULATION_FAILED":
      return "SWAP_SIMULATION_FAILED: Swap simulation failed. No transaction was sent.";
    case "SWAP_REVERTED":
      return "SWAP_REVERTED: Swap transaction reverted.";
    case "TRANSACTION_FAILED":
      return "TRANSACTION_FAILED: Transaction failed.";
    case "USER_REJECTED":
      return "USER_REJECTED: Transaction cancelled.";
    case "QUOTE_FAILED":
    case "UNKNOWN_ERROR":
      return `UNKNOWN_ERROR: ${fallback || "Quote failed."}`;
    default:
      return fallback.includes(":") ? fallback : `UNKNOWN_ERROR: ${fallback}`;
  }
}

export function isWritePending(status: string) {
  return [
    "quoting",
    "approving",
    "approval_confirming",
    "swap_simulating",
    "waiting_wallet",
    "swap_submitted",
    "swap_confirming"
  ].includes(status);
}
