"use client";

import Link from "next/link";
import { CopyButton } from "@/components/CopyButton";
import { formatPercent, formatUsd } from "@/lib/market-data/format";
import { shortAddress } from "@/lib/utils";

export type MarketTokenRecord = {
  id: string;
  chainId: number;
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  logoUrl: string | null;
  priceUsd: string | null;
  priceChange24h: string | null;
  volume24hUsd: string | null;
  liquidityUsd: string | null;
  marketCapUsd: string | null;
  fdvUsd: string | null;
  marketSource: string | null;
  source: "PLATFORM_CREATED" | "EXTERNAL";
  tradable?: boolean;
  marketStatus?: "TRADABLE" | "NOT_TRADABLE" | "NO_MARKET";
  hasMarketData: boolean;
  pool: {
    address: string;
    dex: string;
    version: string | null;
    feeTier?: number | null;
    token0Symbol: string | null;
    token1Symbol: string | null;
    liquidityUsd: string | null;
    volume24hUsd: string | null;
  } | null;
  platformVolume24hUsd?: string;
  platformTrades24h?: number;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export function MarketTokenCard({ token }: { token: MarketTokenRecord }) {
  const displayMarketStatus = token.tradable ? "TRADABLE" : token.marketStatus;
  const sourceLabel = token.source === "PLATFORM_CREATED" ? "Platform" : "External";
  const changeNumber = token.priceChange24h === null ? null : Number(token.priceChange24h);
  const changeClass =
    changeNumber === null || !Number.isFinite(changeNumber)
      ? "text-slate-500"
      : changeNumber >= 0
        ? "text-green-700"
        : "text-red-600";
  const poolLabel = token.pool
    ? `${token.pool.token0Symbol || "Token"} / ${token.pool.token1Symbol || "Token"}`
    : "N/A";
  const dexLabel = token.pool
    ? [token.pool.dex, token.pool.version?.toUpperCase()].filter(Boolean).join(" ")
    : "N/A";

  return (
    <article className="rounded-lg border border-line bg-white p-4 shadow-sm transition hover:border-baseBlue">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {token.logoUrl ? (
            <img
              src={token.logoUrl}
              alt={`${token.name} logo`}
              className="h-10 w-10 shrink-0 rounded-md border border-line object-cover"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100 text-sm font-semibold text-slate-600">
              {token.symbol.slice(0, 2)}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-ink">{token.name}</h2>
            <p className="mt-1 text-sm font-semibold text-baseBlue">{token.symbol}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-md bg-blue-50 px-3 py-1 text-xs font-semibold text-baseBlue">
            {sourceLabel}
          </span>
          <Link
            href={`/tokens/${token.address}`}
            className="rounded-md border border-line bg-white px-3 py-1 text-xs font-semibold text-ink transition hover:border-baseBlue"
          >
            View
          </Link>
        </div>
      </div>
      <div className="mt-4">
        <span className={`rounded-md px-3 py-1 text-xs font-semibold ${marketBadgeClass(displayMarketStatus)}`}>
          {marketStatusLabel(displayMarketStatus)}
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Price" value={formatMarketUsd(token.priceUsd)} />
        <Field label="24h Change" value={formatMarketPercent(token.priceChange24h)} valueClassName={changeClass} />
        <Field label="Market Volume 24h" value={formatMarketUsd(token.volume24hUsd)} />
        <Field label="Platform Volume 24h" value={formatUsd(token.platformVolume24hUsd || "0")} />
        <Field label="Platform Trades 24h" value={String(token.platformTrades24h || 0)} />
        <Field label="Liquidity" value={formatMarketUsd(token.liquidityUsd)} />
        <Field label="Market Cap" value={formatMarketUsd(token.marketCapUsd)} />
        <Field label="FDV" value={formatMarketUsd(token.fdvUsd)} />
      </div>

      <div className="mt-4 space-y-3 border-t border-line pt-4">
        <Field label="Pool" value={poolLabel} />
        <Field label="DEX" value={dexLabel} />
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Contract</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink">{shortAddress(token.address)}</span>
            <CopyButton value={token.address} />
            <a
              href={`https://basescan.org/address/${token.address}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-baseBlue transition hover:border-baseBlue"
            >
              BaseScan
            </a>
          </div>
        </div>
      </div>
    </article>
  );
}

function marketStatusLabel(status: MarketTokenRecord["marketStatus"]) {
  if (status === "TRADABLE") {
    return "Tradable";
  }

  if (status === "NOT_TRADABLE") {
    return "Not Tradable";
  }

  return "No Market";
}

function marketBadgeClass(status: MarketTokenRecord["marketStatus"]) {
  if (status === "TRADABLE") {
    return "bg-green-100 text-green-700";
  }

  if (status === "NOT_TRADABLE") {
    return "bg-amber-100 text-amber-700";
  }

  return "bg-slate-100 text-slate-600";
}

function formatMarketUsd(value: string | null | undefined) {
  return value === null || value === undefined || value === "" ? "-" : formatUsd(value);
}

function formatMarketPercent(value: string | null | undefined) {
  return value === null || value === undefined || value === "" ? "-" : formatPercent(value);
}

function Field({ label, value, valueClassName = "text-ink" }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 break-all text-sm font-semibold ${valueClassName}`}>{value}</p>
    </div>
  );
}
