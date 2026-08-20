import { decodeEventLog, decodeFunctionData, isHash, type Address, type Hash } from "viem";
import { getBaseMainnetClient } from "./baseMainnetClient";
import { PLATFORM_TOKEN_ABI, TOKEN_FACTORY_ABI } from "./contracts";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress } from "./tokenValidation";

export class TokenLaunchExecutionError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "CHAIN_VERIFICATION_FAILED"
  ) {
    super(message);
    this.name = "TokenLaunchExecutionError";
  }
}

export type VerifiedTokenLaunch = {
  address: string;
  creatorAddress: string;
  factoryAddress: string;
  name: string;
  symbol: string;
  totalSupply: string;
  decimals: number;
  transactionHash: string;
  blockNumber: string;
  chainId: number;
};

function getConfiguredTokenFactoryAddress() {
  const address = process.env.TOKEN_FACTORY_ADDRESS || process.env.NEXT_PUBLIC_TOKEN_FACTORY_ADDRESS;

  if (!address) {
    throw new TokenLaunchExecutionError("TOKEN_FACTORY_ADDRESS is not configured", 500, "INVALID_TOKEN_FACTORY");
  }

  return normalizeAddress(address);
}

function classifyRpcError(error: unknown): TokenLaunchExecutionError {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("429")) {
    return new TokenLaunchExecutionError("Base Mainnet RPC is rate limited.", 429, "RPC_RATE_LIMITED");
  }

  if (lower.includes("timeout") || lower.includes("timed out")) {
    return new TokenLaunchExecutionError("Base Mainnet RPC timed out.", 504, "RPC_TIMEOUT");
  }

  if (lower.includes("http request failed") || lower.includes("fetch failed") || lower.includes("econn")) {
    return new TokenLaunchExecutionError("Base Mainnet RPC is unavailable.", 503, "RPC_UNAVAILABLE");
  }

  return new TokenLaunchExecutionError(message || "Network error.", 503, "NETWORK_ERROR");
}

export async function verifyTokenLaunchTransaction({
  transactionHash,
  creatorAddress,
  name,
  symbol,
  totalSupply
}: {
  transactionHash: string;
  creatorAddress: string;
  name: string;
  symbol: string;
  totalSupply: string;
}): Promise<VerifiedTokenLaunch> {
  if (!isHash(transactionHash)) {
    throw new TokenLaunchExecutionError("transactionHash must be a valid transaction hash", 400, "INVALID_LAUNCH_CONFIG");
  }

  const expectedFactory = getConfiguredTokenFactoryAddress();
  const expectedCreator = normalizeAddress(creatorAddress);
  const client = getBaseMainnetClient();
  let chainId: number;
  let receipt: Awaited<ReturnType<typeof client.getTransactionReceipt>> | null;
  let transaction: Awaited<ReturnType<typeof client.getTransaction>> | null;

  try {
    [chainId, receipt, transaction] = await Promise.all([
      client.getChainId(),
      client.getTransactionReceipt({ hash: transactionHash as Hash }).catch(() => null),
      client.getTransaction({ hash: transactionHash as Hash }).catch(() => null)
    ]);
  } catch (error) {
    throw classifyRpcError(error);
  }

  if (chainId !== BASE_MAINNET_CHAIN_ID) {
    throw new TokenLaunchExecutionError("Invalid network. Expected Base Mainnet.", 400, "INVALID_NETWORK");
  }

  if (!receipt || !transaction) {
    throw new TokenLaunchExecutionError("Token creation transaction was not found.", 404, "CHAIN_VERIFICATION_FAILED");
  }

  if (!receipt.blockNumber) {
    throw new TokenLaunchExecutionError("Transaction submitted. Confirmation is still pending.", 409, "NETWORK_ERROR");
  }

  if (normalizeAddress(transaction.from) !== expectedCreator) {
    throw new TokenLaunchExecutionError("Creator wallet does not match transaction sender.", 403, "CHAIN_VERIFICATION_FAILED");
  }

  if (!transaction.to || normalizeAddress(transaction.to) !== expectedFactory) {
    throw new TokenLaunchExecutionError("Transaction did not call the configured TokenFactory.", 400, "INVALID_TOKEN_FACTORY");
  }

  if (receipt.status !== "success") {
    throw new TokenLaunchExecutionError("Token creation transaction reverted.", 400, "TRANSACTION_REVERTED");
  }

  try {
    const decoded = decodeFunctionData({
      abi: TOKEN_FACTORY_ABI,
      data: transaction.input
    });

    if (decoded.functionName !== "createToken") {
      throw new Error("Wrong function");
    }

    const [decodedName, decodedSymbol, decodedTotalSupply] = decoded.args;
    if (decodedName !== name || decodedSymbol !== symbol || decodedTotalSupply.toString() !== totalSupply) {
      throw new Error("Wrong arguments");
    }
  } catch {
    throw new TokenLaunchExecutionError("Transaction calldata does not match launch configuration.", 400, "INVALID_LAUNCH_CONFIG");
  }

  const event = receipt.logs
    .filter((log) => normalizeAddress(log.address) === expectedFactory)
    .map((log) => {
      try {
        return decodeEventLog({
          abi: TOKEN_FACTORY_ABI,
          data: log.data,
          topics: log.topics
        });
      } catch {
        return null;
      }
    })
    .find((log) => log?.eventName === "TokenCreated");

  if (!event || event.eventName !== "TokenCreated") {
    throw new TokenLaunchExecutionError("TOKEN_CREATION_EVENT_NOT_FOUND", 400, "TOKEN_CREATION_EVENT_NOT_FOUND");
  }

  const tokenAddress = normalizeAddress(event.args.token);
  const eventCreator = normalizeAddress(event.args.creator);

  if (eventCreator !== expectedCreator) {
    throw new TokenLaunchExecutionError("TokenCreated creator does not match wallet.", 400, "CHAIN_VERIFICATION_FAILED");
  }

  if (event.args.name !== name || event.args.symbol !== symbol || event.args.totalSupply.toString() !== totalSupply) {
    throw new TokenLaunchExecutionError("TokenCreated event does not match launch configuration.", 400, "INVALID_LAUNCH_CONFIG");
  }

  let chainName: string;
  let chainSymbol: string;
  let decimals: number;
  let rawTotalSupply: bigint;

  try {
    [chainName, chainSymbol, decimals, rawTotalSupply] = await Promise.all([
      client.readContract({
        address: tokenAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "name"
      }),
      client.readContract({
        address: tokenAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "symbol"
      }),
      client.readContract({
        address: tokenAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "decimals"
      }),
      client.readContract({
        address: tokenAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "totalSupply"
      })
    ]);
  } catch (error) {
    throw classifyRpcError(error);
  }

  if (chainName !== name || chainSymbol !== symbol || decimals !== 18) {
    throw new TokenLaunchExecutionError("On-chain token metadata does not match launch configuration.", 400, "CHAIN_VERIFICATION_FAILED");
  }

  if (rawTotalSupply !== BigInt(totalSupply) * 10n ** 18n) {
    throw new TokenLaunchExecutionError("On-chain totalSupply does not match launch configuration.", 400, "CHAIN_VERIFICATION_FAILED");
  }

  return {
    address: tokenAddress,
    creatorAddress: expectedCreator,
    factoryAddress: expectedFactory,
    name,
    symbol,
    totalSupply,
    decimals,
    transactionHash: transactionHash.toLowerCase(),
    blockNumber: receipt.blockNumber.toString(),
    chainId
  };
}
