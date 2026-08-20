import type { Trade, TradeSide } from "@prisma/client";
import { getAddress, isAddress } from "viem";
import { prisma } from "../prisma";
import { normalizeAddress } from "../tokenValidation";
import { TRADING_CHAIN_ID } from "./constants";

export type TradingStatsRange = "24h" | "7d" | "30d" | "all";

export type TradingStats = {
  volumeUsd: string;
  trades: number;
  buyVolumeUsd: string;
  sellVolumeUsd: string;
  buyTrades: number;
  sellTrades: number;
  uniqueTraders: number;
};

export type TradingStatsResponse = {
  chainId: number;
  range: TradingStatsRange;
  tokenAddress: string | null;
  stats: TradingStats;
};

export function parseTradingStatsRange(value: string | null): TradingStatsRange {
  if (value === null || value === "" || value === "24h") {
    return "24h";
  }

  if (value === "7d" || value === "30d" || value === "all") {
    return value;
  }

  throw new Error("range must be 24h, 7d, 30d, or all");
}

export function parseStatsAddress(value: string) {
  if (!isAddress(value)) {
    throw new Error("address must be a valid Ethereum address");
  }

  return normalizeAddress(getAddress(value));
}

export async function getPlatformTradingStats({
  range,
  wallet,
  tokenAddress
}: {
  range: TradingStatsRange;
  wallet?: string;
  tokenAddress?: string;
}): Promise<TradingStatsResponse> {
  const since = getRangeStart(range);
  const normalizedWallet = wallet ? parseStatsAddress(wallet) : undefined;
  const normalizedToken = tokenAddress ? parseStatsAddress(tokenAddress) : undefined;
  const trades = await prisma.trade.findMany({
    where: {
      chainId: TRADING_CHAIN_ID,
      status: "SUCCESS",
      ...(normalizedWallet ? { walletAddress: normalizedWallet } : {}),
      ...(normalizedToken ? { tokenAddress: normalizedToken } : {}),
      ...(since ? { timestamp: { gte: since } } : {})
    }
  });

  return {
    chainId: TRADING_CHAIN_ID,
    range,
    tokenAddress: normalizedToken || null,
    stats: calculateTradingStats(trades)
  };
}

export async function assertTokenExists(address: string) {
  const normalized = parseStatsAddress(address);
  const [token, marketToken] = await Promise.all([
    prisma.token.findFirst({
      where: {
        chainId: TRADING_CHAIN_ID,
        address: normalized
      },
      select: { address: true }
    }),
    prisma.marketToken.findUnique({
      where: {
        chainId_address: {
          chainId: TRADING_CHAIN_ID,
          address: normalized
        }
      },
      select: { address: true }
    })
  ]);

  if (!token && !marketToken) {
    throw new Error("Token not found");
  }

  return normalized;
}

export function calculateTradingStats(trades: Pick<Trade, "walletAddress" | "side" | "amountIn" | "amountOut" | "inputTokenSymbol" | "outputTokenSymbol">[]): TradingStats {
  let buyVolume = 0n;
  let sellVolume = 0n;
  let buyTrades = 0;
  let sellTrades = 0;
  const traders = new Set<string>();

  for (const trade of trades) {
    traders.add(trade.walletAddress.toLowerCase());
    const volume = getUsdcVolumeRaw(trade);
    if (trade.side === "BUY") {
      buyTrades += 1;
      buyVolume += volume;
    } else {
      sellTrades += 1;
      sellVolume += volume;
    }
  }

  return {
    volumeUsd: formatUsdRaw(buyVolume + sellVolume),
    trades: trades.length,
    buyVolumeUsd: formatUsdRaw(buyVolume),
    sellVolumeUsd: formatUsdRaw(sellVolume),
    buyTrades,
    sellTrades,
    uniqueTraders: traders.size
  };
}

export function getUsdcVolumeRaw(trade: Pick<Trade, "side" | "amountIn" | "amountOut" | "inputTokenSymbol" | "outputTokenSymbol">) {
  if (trade.inputTokenSymbol === "USDC") {
    return safeBigInt(trade.amountIn);
  }

  if (trade.outputTokenSymbol === "USDC" && trade.amountOut) {
    return safeBigInt(trade.amountOut);
  }

  return 0n;
}

export function formatUsdRaw(value: bigint) {
  const divisor = 1_000_000n;
  const whole = value / divisor;
  const fraction = value % divisor;

  if (fraction === 0n) {
    return whole.toString();
  }

  return `${whole}.${fraction.toString().padStart(6, "0").replace(/0+$/, "")}`;
}

export function getRangeStart(range: TradingStatsRange, now = new Date()) {
  if (range === "all") {
    return null;
  }

  const days = range === "24h" ? 1 : range === "7d" ? 7 : 30;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function parseTradeSideFilter(value: string | null): TradeSide | undefined {
  if (!value || value === "ALL") {
    return undefined;
  }

  if (value === "BUY" || value === "SELL") {
    return value;
  }

  throw new Error("side must be BUY, SELL, or ALL");
}

function safeBigInt(value: string) {
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}
