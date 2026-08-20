"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { formatUsd } from "@/lib/market-data/format";
import { formatTokenAmount, shortAddress } from "@/lib/utils";

export type TradeRecord = {
  id: string;
  transactionHash: string;
  walletAddress: string;
  chainId: number;
  tokenAddress: string;
  tokenSymbol: string;
  side: "BUY" | "SELL";
  amountIn: string;
  amountOut: string | null;
  inputTokenAddress: string;
  outputTokenAddress: string;
  inputTokenSymbol: string;
  outputTokenSymbol: string;
  route: unknown;
  status: "PENDING" | "SUCCESS" | "FAILED";
  blockNumber: string | null;
  timestamp: string | null;
  createdAt: string;
  updatedAt: string;
};

type TradeListResponse = {
  trades: TradeRecord[];
  total: number;
  page: number;
  limit: number;
  stats?: {
    volumeUsd: string;
    trades: number;
    buyVolumeUsd: string;
    sellVolumeUsd: string;
  };
};

export function TradeHistory({
  wallet,
  token,
  side,
  from,
  to,
  limit = 10,
  compact = false,
  showStats = false
}: {
  wallet?: string;
  token?: string;
  side?: "BUY" | "SELL" | "ALL";
  from?: string;
  to?: string;
  limit?: number;
  compact?: boolean;
  showStats?: boolean;
}) {
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [stats, setStats] = useState<TradeListResponse["stats"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadTrades() {
      if ((wallet && !isAddress(wallet)) || (token && !isAddress(token))) {
        setError("Invalid trade filter.");
        return;
      }

      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          page: "1",
          limit: String(limit)
        });
        if (wallet) {
          params.set("wallet", wallet);
        }
        if (token) {
          params.set("token", token);
        }
        if (side && side !== "ALL") {
          params.set("side", side);
        }
        if (from) {
          params.set("from", from);
        }
        if (to) {
          params.set("to", to);
        }

        const response = await fetch(`/api/trades?${params.toString()}`);
        if (!response.ok) {
          throw new Error("Failed to load trades.");
        }

        const body = (await response.json()) as TradeListResponse;
        if (active) {
          setTrades(body.trades);
          setStats(body.stats || null);
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Failed to load trades.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadTrades();

    return () => {
      active = false;
    };
  }, [from, limit, side, to, token, wallet]);

  if (loading) {
    return <p className="mt-3 text-sm text-slate-600">Loading trades...</p>;
  }

  if (error) {
    return <p className="mt-3 text-sm font-semibold text-red-600">{error}</p>;
  }

  if (trades.length === 0) {
    return (
      <div>
        {showStats && stats ? <TradeStatsSummary stats={stats} /> : null}
        <p className="mt-3 text-sm text-slate-600">No trades recorded yet.</p>
      </div>
    );
  }

  if (compact) {
    return (
      <div>
        {showStats && stats ? <TradeStatsSummary stats={stats} /> : null}
        <div className="mt-4 space-y-2">
          {trades.map((trade) => (
            <TradeCompactRow key={trade.id} trade={trade} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {showStats && stats ? <TradeStatsSummary stats={stats} /> : null}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[900px] border-separate border-spacing-0 text-left text-sm">
        <thead>
          <tr className="text-xs uppercase tracking-wide text-slate-500">
            <th className="border-b border-line py-3 pr-4">Time</th>
            <th className="border-b border-line py-3 pr-4">Side</th>
            <th className="border-b border-line py-3 pr-4">Token</th>
            <th className="border-b border-line py-3 pr-4">Amount In</th>
            <th className="border-b border-line py-3 pr-4">Amount Out</th>
            <th className="border-b border-line py-3 pr-4">Status</th>
            <th className="border-b border-line py-3 pr-4">Price</th>
            <th className="border-b border-line py-3 pr-4">Wallet</th>
            <th className="border-b border-line py-3 pr-4">Tx</th>
            <th className="border-b border-line py-3 pr-4">BaseScan</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade) => (
            <tr key={trade.id}>
              <td className="border-b border-line py-4 pr-4 text-slate-600">{formatTradeTime(trade.timestamp || trade.createdAt)}</td>
              <td className="border-b border-line py-4 pr-4 font-semibold text-ink">{trade.side}</td>
              <td className="border-b border-line py-4 pr-4">
                <Link href={`/tokens/${trade.tokenAddress}`} className="font-semibold text-baseBlue">
                  {trade.tokenSymbol}
                </Link>
              </td>
              <td className="border-b border-line py-4 pr-4 text-slate-700">{formatTradeAmount(trade.amountIn, trade.inputTokenSymbol)}</td>
              <td className="border-b border-line py-4 pr-4 text-slate-700">
                {trade.amountOut ? formatTradeAmount(trade.amountOut, trade.outputTokenSymbol) : "N/A"}
              </td>
              <td className="border-b border-line py-4 pr-4">
                <StatusBadge status={trade.status} />
              </td>
              <td className="border-b border-line py-4 pr-4 text-slate-700">{formatTradePrice(trade)}</td>
              <td className="border-b border-line py-4 pr-4 text-slate-700">{shortAddress(trade.walletAddress)}</td>
              <td className="border-b border-line py-4 pr-4">
                <Link href={`/trades/${trade.transactionHash}`} className="font-semibold text-baseBlue">
                  {shortAddress(trade.transactionHash)}
                </Link>
              </td>
              <td className="border-b border-line py-4 pr-4">
                <a href={`https://basescan.org/tx/${trade.transactionHash}`} target="_blank" rel="noreferrer" className="font-semibold text-baseBlue">
                  BaseScan
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function TradeStatsSummary({ stats }: { stats: NonNullable<TradeListResponse["stats"]> }) {
  return (
    <div className="mt-5 grid gap-3 sm:grid-cols-4">
      <SummaryMetric label="Total Volume" value={formatUsd(stats.volumeUsd)} />
      <SummaryMetric label="Total Trades" value={String(stats.trades)} />
      <SummaryMetric label="Buy Volume" value={formatUsd(stats.buyVolumeUsd)} />
      <SummaryMetric label="Sell Volume" value={formatUsd(stats.sellVolumeUsd)} />
    </div>
  );
}

function SummaryMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function TradeCompactRow({ trade }: { trade: TradeRecord }) {
  const price = formatTradePrice(trade);

  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {trade.side} {trade.tokenSymbol}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {formatTradeAmount(trade.amountIn, trade.inputTokenSymbol)} {"->"} {trade.amountOut ? formatTradeAmount(trade.amountOut, trade.outputTokenSymbol) : "N/A"}
          </p>
        </div>
        <StatusBadge status={trade.status} />
      </div>
      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
        <CompactMetric label="Price" value={price} />
        <CompactMetric label="Wallet" value={shortAddress(trade.walletAddress)} />
        <CompactMetric label="Time" value={formatTradeTime(trade.timestamp || trade.createdAt)} />
        <CompactMetric label="Tx" value={shortAddress(trade.transactionHash)} />
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
        <Link href={`/trades/${trade.transactionHash}`} className="text-baseBlue">
          Details
        </Link>
        <a href={`https://basescan.org/tx/${trade.transactionHash}`} target="_blank" rel="noreferrer" className="text-baseBlue">
          BaseScan
        </a>
      </div>
    </div>
  );
}

function CompactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all font-semibold text-ink">{value}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: TradeRecord["status"] }) {
  const className =
    status === "SUCCESS"
      ? "bg-green-100 text-green-700"
      : status === "FAILED"
        ? "bg-red-100 text-red-700"
        : "bg-amber-100 text-amber-700";

  return <span className={`rounded-md px-3 py-1 text-xs font-semibold ${className}`}>{status}</span>;
}

function formatTradeAmount(value: string, symbol: string) {
  try {
    const decimals = symbol === "USDC" ? 6 : 18;
    return `${formatTokenAmount(BigInt(value), decimals)} ${symbol}`;
  } catch {
    return `${value} ${symbol}`;
  }
}

function formatTradeTime(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatTradePrice(trade: TradeRecord) {
  if (!trade.amountOut) {
    return "Price unavailable";
  }

  try {
    const usdcRaw = trade.inputTokenSymbol === "USDC" ? BigInt(trade.amountIn) : BigInt(trade.amountOut);
    const tokenRaw = trade.inputTokenSymbol === "USDC" ? BigInt(trade.amountOut) : BigInt(trade.amountIn);

    if (tokenRaw <= 0n) {
      return "Price unavailable";
    }

    const scaledPrice = (usdcRaw * 10n ** 18n) / tokenRaw;
    return `${formatTokenAmount(scaledPrice, 6)} USDC/${trade.tokenSymbol}`;
  } catch {
    return "Price unavailable";
  }
}
