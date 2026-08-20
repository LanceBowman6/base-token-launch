export type TokenLaunchExecutionStatusCode =
  | "USER_REJECTED"
  | "RPC_TIMEOUT"
  | "RPC_UNAVAILABLE"
  | "RPC_RATE_LIMITED"
  | "TRANSACTION_REVERTED"
  | "CHAIN_VERIFICATION_FAILED"
  | "TOKEN_CREATION_EVENT_NOT_FOUND"
  | "INVALID_LAUNCH_CONFIG"
  | "INVALID_NETWORK"
  | "INVALID_TOKEN_FACTORY"
  | "DUPLICATE_TRANSACTION"
  | "UNKNOWN_ERROR";

export type LaunchConfigRuntimeStatus = "CREATING" | "EXECUTED" | "FAILED";

export function getLaunchStatusAfterExecutionError(code: string): LaunchConfigRuntimeStatus {
  if (["RPC_TIMEOUT", "RPC_UNAVAILABLE", "RPC_RATE_LIMITED", "UNKNOWN_ERROR"].includes(code)) {
    return "CREATING";
  }

  return "FAILED";
}

export function getLaunchStatusAfterExecutionResult(code?: string): LaunchConfigRuntimeStatus {
  if (code === "DUPLICATE_TRANSACTION" || !code) {
    return "EXECUTED";
  }

  return getLaunchStatusAfterExecutionError(code);
}

export function getLaunchMarketReadiness({
  hasMarketToken,
  poolCount,
  tradeCount
}: {
  hasMarketToken: boolean;
  poolCount: number;
  tradeCount: number;
}) {
  return {
    marketDataStatus: hasMarketToken ? "AVAILABLE" : "NO_MARKET_DATA",
    poolStatus: poolCount > 0 ? "POOL_AVAILABLE" : "NO_POOL",
    tradeStatus: tradeCount > 0 ? "TRADES_AVAILABLE" : "NO_TRADES",
    tradingStatus: hasMarketToken && poolCount > 0 ? "READY" : "NO_LIQUIDITY"
  } as const;
}
