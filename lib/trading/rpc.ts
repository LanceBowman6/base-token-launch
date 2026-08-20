import { getBaseMainnetClient } from "../baseMainnetClient";
import { TRADING_CHAIN_ID } from "./constants";
import { TradingError } from "./types";

const RPC_TIMEOUT_MS = 8000;

export async function withRpcTimeout<T>(operation: Promise<T>, timeoutMs = RPC_TIMEOUT_MS) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new TradingError("RPC request timed out.", 504, "RPC_TIMEOUT")), timeoutMs);
  });

  try {
    return await Promise.race([operation, timeoutPromise]);
  } catch (error) {
    throw classifyRpcError(error);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

export async function withRpcRetry<T>(operation: () => Promise<T>, attempts = 2) {
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const classified = classifyRpcError(error);
      if (classified.code === "RPC_RATE_LIMITED" || classified.code === "QUOTE_REVERTED") {
        throw classified;
      }

      if (attempt < attempts - 1) {
        await delay(250 * (attempt + 1));
      }
    }
  }

  throw classifyRpcError(lastError);
}

export async function checkBaseRpcHealth() {
  const startedAt = Date.now();

  try {
    const client = getBaseMainnetClient();
    const [chainId, blockNumber] = await withRpcTimeout(
      Promise.all([client.getChainId(), client.getBlockNumber()]),
      RPC_TIMEOUT_MS
    );
    const latencyMs = Date.now() - startedAt;

    return {
      ok: chainId === TRADING_CHAIN_ID,
      chainId,
      blockNumber: blockNumber.toString(),
      latencyMs,
      error: chainId === TRADING_CHAIN_ID ? null : "Unexpected chainId"
    };
  } catch (error) {
    const classified = classifyRpcError(error);
    return {
      ok: false,
      chainId: TRADING_CHAIN_ID,
      blockNumber: null,
      latencyMs: Date.now() - startedAt,
      error: classified.code
    };
  }
}

export function classifyRpcError(error: unknown) {
  if (error instanceof TradingError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error || "");
  const lower = message.toLowerCase();

  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("over rate limit")) {
    return new TradingError("RPC provider is rate limited.", 429, "RPC_RATE_LIMITED");
  }

  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("abort")) {
    return new TradingError("RPC request timed out.", 504, "RPC_TIMEOUT");
  }

  if (lower.includes("revert") || lower.includes("execution reverted")) {
    return new TradingError("Quote reverted.", 502, "QUOTE_REVERTED");
  }

  if (lower.includes("network") || lower.includes("fetch failed") || lower.includes("econn") || lower.includes("eai_again")) {
    return new TradingError("RPC provider is unavailable.", 502, "RPC_UNAVAILABLE");
  }

  return new TradingError("Quote failed.", 502, "QUOTE_FAILED");
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
