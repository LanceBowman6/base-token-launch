"use client";

import Link from "next/link";
import type { MarketTokenRecord } from "@/components/MarketTokenCard";
import { formatPercent, formatUsd } from "@/lib/market-data/format";

export function MarketRankingCard({ token, rank }: { token: MarketTokenRecord; rank: number }) {
  const changeNumber = token.priceChange24h === null ? null : Number(token.priceChange24h);
  const changeClass =
    changeNumber === null || !Number.isFinite(changeNumber)
      ? "text-slate-500"
      : changeNumber >= 0
        ? "text-green-700"
        : "text-red-600";

  return (
    <Link
      href={`/tokens/${token.address}`}
      className="block rounded-lg border border-line bg-white p-3 shadow-sm transition hover:border-baseBlue hover:shadow-md"
    >
      <div className="flex items-start gap-3">
        <span className="mt-1 w-6 shrink-0 text-sm font-semibold text-slate-500">#{rank}</span>
        {token.logoUrl ? (
          <img
            src={token.logoUrl}
            alt={`${token.name} logo`}
            className="h-9 w-9 shrink-0 rounded-md border border-line object-cover"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-600">
            {token.symbol.slice(0, 2)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{token.name}</p>
              <p className="mt-0.5 text-xs font-semibold text-baseBlue">{token.symbol}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-ink">{formatUsd(token.priceUsd)}</p>
              <p className={`mt-0.5 text-xs font-semibold ${changeClass}`}>{formatPercent(token.priceChange24h)}</p>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <Metric label="Vol" value={formatUsd(token.volume24hUsd)} />
            <Metric label="Liq" value={formatUsd(token.liquidityUsd)} />
          </div>
        </div>
      </div>
    </Link>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-slate-50 px-2 py-1.5">
      <span className="font-semibold text-slate-500">{label}</span>
      <span className="ml-1 font-semibold text-ink">{value}</span>
    </div>
  );
}
