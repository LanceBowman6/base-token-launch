"use client";

import { useEffect, useState } from "react";
import { formatUsd } from "@/lib/market-data/format";

type Stats = {
  volumeUsd: string;
  trades: number;
  buyVolumeUsd: string;
  sellVolumeUsd: string;
  buyTrades: number;
  sellTrades: number;
  uniqueTraders: number;
};

type StatsResponse = {
  stats: Stats;
};

const ZERO_STATS: Stats = {
  volumeUsd: "0",
  trades: 0,
  buyVolumeUsd: "0",
  sellVolumeUsd: "0",
  buyTrades: 0,
  sellTrades: 0,
  uniqueTraders: 0
};

export function TradingStatsPanel({
  endpoint,
  title = "Trading Statistics",
  emptyText = "No trading activity yet."
}: {
  endpoint: string;
  title?: string;
  emptyText?: string;
}) {
  const [stats, setStats] = useState<Stats>(ZERO_STATS);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;

    async function loadStats() {
      setStatus("loading");

      try {
        const response = await fetch(endpoint);
        if (!response.ok) {
          throw new Error("Trading stats could not be loaded.");
        }

        const body = (await response.json()) as StatsResponse;
        if (active) {
          setStats(body.stats || ZERO_STATS);
          setStatus("ready");
        }
      } catch {
        if (active) {
          setStats(ZERO_STATS);
          setStatus("error");
        }
      }
    }

    loadStats();

    return () => {
      active = false;
    };
  }, [endpoint]);

  const hasActivity = stats.trades > 0;

  return (
    <section className="rounded-lg border border-line bg-white p-6 shadow-sm">
      <h3 className="text-xl font-semibold text-ink">{title}</h3>
      <p className="mt-1 text-sm text-slate-600">Platform Trading Data from verified saved trades.</p>
      {status === "loading" ? (
        <p className="mt-4 text-sm font-semibold text-slate-600">Loading trading stats...</p>
      ) : status === "error" ? (
        <p className="mt-4 text-sm font-semibold text-red-600">Trading stats could not be loaded.</p>
      ) : !hasActivity ? (
        <p className="mt-4 text-sm font-semibold text-slate-600">{emptyText}</p>
      ) : null}
      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat label="24h Volume" value={formatUsd(stats.volumeUsd)} />
        <Stat label="24h Trades" value={String(stats.trades)} />
        <Stat label="Buy Volume" value={formatUsd(stats.buyVolumeUsd)} />
        <Stat label="Sell Volume" value={formatUsd(stats.sellVolumeUsd)} />
        <Stat label="Buy Trades" value={String(stats.buyTrades)} />
        <Stat label="Sell Trades" value={String(stats.sellTrades)} />
        <Stat label="Traders" value={String(stats.uniqueTraders)} />
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}
