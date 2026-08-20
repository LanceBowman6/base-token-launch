import { decodeEventLog, decodeFunctionData, type Address, type Hex, type Log } from "viem";
import { getBaseMainnetClient } from "./baseMainnetClient";
import { type TradeCreateInput } from "./tradeValidation";
import { ERC20_TRADING_ABI, UNISWAP_V3_SWAP_ROUTER_02_ABI } from "./trading/abis";
import { BASE_USDC_ADDRESS, TRADING_CHAIN_ID, UNISWAP_V3_SWAP_ROUTER_02_ADDRESS } from "./trading/constants";
import { normalizeAddress } from "./tokenValidation";

export class TradeVerificationError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "TRADE_VERIFICATION_FAILED"
  ) {
    super(message);
    this.name = "TradeVerificationError";
  }
}

export type VerifiedTrade = {
  transactionHash: Hex;
  walletAddress: string;
  chainId: number;
  tokenAddress: string;
  tokenSymbol: string;
  side: "BUY" | "SELL";
  amountIn: string;
  amountOut: string;
  inputTokenAddress: string;
  outputTokenAddress: string;
  inputTokenSymbol: string;
  outputTokenSymbol: string;
  route: {
    type: "direct" | "two_hop" | "unknown";
    router: string;
    deadline: string | null;
  };
  status: "SUCCESS" | "FAILED";
  blockNumber: string;
  timestamp: Date | null;
};

type DecodedRouterInput = {
  amountIn: bigint;
  amountOutMinimum: bigint;
  tokenIn: string | null;
  tokenOut: string | null;
  routeType: "direct" | "two_hop" | "unknown";
  deadline: bigint | null;
};

export async function verifyTradeTransaction(input: TradeCreateInput): Promise<VerifiedTrade> {
  const client = getBaseMainnetClient();
  const [chainId, receipt, transaction] = await Promise.all([
    client.getChainId(),
    client.getTransactionReceipt({ hash: input.transactionHash }).catch(() => null),
    client.getTransaction({ hash: input.transactionHash }).catch(() => null)
  ]);

  if (chainId !== TRADING_CHAIN_ID) {
    throw new TradeVerificationError("Wrong chain.", 400, "WRONG_CHAIN");
  }

  if (!receipt || !transaction) {
    throw new TradeVerificationError("Trade transaction not found.", 404, "TRADE_NOT_FOUND");
  }

  if (!receipt.blockNumber) {
    throw new TradeVerificationError("Trade transaction is pending.", 409, "TRADE_PENDING");
  }

  if (normalizeAddress(transaction.from) !== normalizeAddress(input.walletAddress)) {
    throw new TradeVerificationError("Wallet does not match transaction sender.", 403, "UNAUTHORIZED_WALLET");
  }

  if (!transaction.to || normalizeAddress(transaction.to) !== normalizeAddress(UNISWAP_V3_SWAP_ROUTER_02_ADDRESS)) {
    throw new TradeVerificationError("Transaction is not a supported Uniswap V3 Router trade.", 400, "INVALID_TRADE_TRANSACTION");
  }

  if (receipt.status !== "success") {
    throw new TradeVerificationError("Trade transaction failed.", 400, "TRANSACTION_FAILED");
  }

  const decoded = decodeRouterInput(transaction.input);
  if (decoded.amountIn <= 0n) {
    throw new TradeVerificationError("amountIn is invalid.", 400, "INVALID_AMOUNT");
  }

  const pair = verifySupportedPair({ input, decoded });
  const amountOut = extractAmountOutFromLogs({
    logs: receipt.logs,
    outputTokenAddress: pair.outputTokenAddress,
    walletAddress: input.walletAddress
  });
  if (amountOut <= 0n) {
    throw new TradeVerificationError("Could not verify swap amountOut.", 400, "INVALID_AMOUNT");
  }

  const block = await client.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null);

  return {
    transactionHash: input.transactionHash,
    walletAddress: normalizeAddress(input.walletAddress),
    chainId: TRADING_CHAIN_ID,
    tokenAddress: normalizeAddress(input.tokenAddress),
    tokenSymbol: input.tokenSymbol,
    side: pair.side,
    amountIn: (decoded.amountIn || 0n).toString(),
    amountOut: amountOut.toString(),
    inputTokenAddress: pair.inputTokenAddress,
    outputTokenAddress: pair.outputTokenAddress,
    inputTokenSymbol: pair.inputTokenSymbol,
    outputTokenSymbol: pair.outputTokenSymbol,
    route: {
      type: decoded.routeType,
      router: normalizeAddress(UNISWAP_V3_SWAP_ROUTER_02_ADDRESS),
      deadline: decoded.deadline?.toString() || null
    },
    status: "SUCCESS",
    blockNumber: receipt.blockNumber.toString(),
    timestamp: block ? new Date(Number(block.timestamp) * 1000) : null
  };
}

function decodeRouterInput(input: Hex): DecodedRouterInput {
  try {
    const decoded = decodeFunctionData({
      abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
      data: input
    });

    if (decoded.functionName === "multicall") {
      const [deadline, calls] = decoded.args as readonly [bigint, readonly Hex[]];
      const inner: DecodedRouterInput = calls[0]
        ? decodeRouterInput(calls[0])
        : { amountIn: 0n, amountOutMinimum: 0n, tokenIn: null, tokenOut: null, routeType: "unknown", deadline: null };
      return {
        ...inner,
        deadline
      };
    }

    if (decoded.functionName === "exactInputSingle") {
      const [params] = decoded.args as readonly [{
        tokenIn: Address;
        tokenOut: Address;
        fee: number;
        recipient: Address;
        amountIn: bigint;
        amountOutMinimum: bigint;
        sqrtPriceLimitX96: bigint;
      }];
      return {
        amountIn: params.amountIn,
        amountOutMinimum: params.amountOutMinimum,
        tokenIn: normalizeAddress(params.tokenIn),
        tokenOut: normalizeAddress(params.tokenOut),
        routeType: "direct" as const,
        deadline: null
      };
    }

    if (decoded.functionName === "exactInput") {
      const [params] = decoded.args as readonly [{
        path: Hex;
        recipient: Address;
        amountIn: bigint;
        amountOutMinimum: bigint;
      }];
      return {
        amountIn: params.amountIn,
        amountOutMinimum: params.amountOutMinimum,
        ...decodeV3PathEndpoints(params.path),
        routeType: "two_hop" as const,
        deadline: null
      };
    }
  } catch {
    return {
      amountIn: 0n,
      amountOutMinimum: 0n,
      tokenIn: null,
      tokenOut: null,
      routeType: "unknown" as const,
      deadline: null
    };
  }

  return {
    amountIn: 0n,
    amountOutMinimum: 0n,
    tokenIn: null,
    tokenOut: null,
    routeType: "unknown" as const,
    deadline: null
  };
}

function decodeV3PathEndpoints(path: Hex) {
  const normalized = path.toLowerCase();
  if (!/^0x[0-9a-f]+$/.test(normalized) || normalized.length < 2 + 40 + 6 + 40) {
    return {
      tokenIn: null,
      tokenOut: null
    };
  }

  const tokenIn = `0x${normalized.slice(2, 42)}`;
  const tokenOut = `0x${normalized.slice(-40)}`;
  return {
    tokenIn: normalizeAddress(tokenIn),
    tokenOut: normalizeAddress(tokenOut)
  };
}

function verifySupportedPair({ input, decoded }: { input: TradeCreateInput; decoded: DecodedRouterInput }): {
  side: "BUY" | "SELL";
  inputTokenAddress: string;
  outputTokenAddress: string;
  inputTokenSymbol: string;
  outputTokenSymbol: string;
} {
  if (!decoded.tokenIn || !decoded.tokenOut) {
    throw new TradeVerificationError("Unsupported trade pair.", 400, "UNSUPPORTED_TRADE_PAIR");
  }

  const tokenAddress = normalizeAddress(input.tokenAddress);
  const usdcAddress = normalizeAddress(BASE_USDC_ADDRESS);
  const tokenIn = normalizeAddress(decoded.tokenIn);
  const tokenOut = normalizeAddress(decoded.tokenOut);
  const expectedSide =
    tokenIn === usdcAddress && tokenOut === tokenAddress
      ? "BUY"
      : tokenIn === tokenAddress && tokenOut === usdcAddress
        ? "SELL"
        : null;

  if (!expectedSide) {
    throw new TradeVerificationError("Unsupported trade pair.", 400, "UNSUPPORTED_TRADE_PAIR");
  }

  if (input.side !== expectedSide) {
    throw new TradeVerificationError("Trade side does not match on-chain token direction.", 400, "INVALID_TRADE_SIDE");
  }

  return {
    side: expectedSide,
    inputTokenAddress: tokenIn,
    outputTokenAddress: tokenOut,
    inputTokenSymbol: expectedSide === "BUY" ? "USDC" : input.tokenSymbol,
    outputTokenSymbol: expectedSide === "BUY" ? input.tokenSymbol : "USDC"
  };
}

export function extractAmountOutFromLogs({
  logs,
  outputTokenAddress,
  walletAddress
}: {
  logs: readonly Log[];
  outputTokenAddress: string;
  walletAddress: string;
}) {
  const normalizedOutputToken = normalizeAddress(outputTokenAddress);
  const normalizedWallet = normalizeAddress(walletAddress);
  let amountOut = 0n;

  for (const log of logs) {
    if (normalizeAddress(log.address) !== normalizedOutputToken) {
      continue;
    }

    try {
      const event = decodeEventLog({
        abi: ERC20_TRADING_ABI,
        data: log.data,
        topics: log.topics
      });

      if (event.eventName !== "Transfer") {
        continue;
      }

      const args = event.args as { from?: Address; to?: Address; value?: bigint };
      if (args.to && normalizeAddress(args.to) === normalizedWallet && typeof args.value === "bigint") {
        amountOut += args.value;
      }
    } catch {
      continue;
    }
  }

  return amountOut;
}
