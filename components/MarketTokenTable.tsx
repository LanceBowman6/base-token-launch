"use client";

import Link from "next/link";
import type { MarketTokenRecord } from "@/components/MarketTokenCard";
import { formatMarketValue, hasUsableMarketData } from "@/components/marketTokenDisplay";
import { formatPercent, formatUsd } from "@/lib/market-data/format";
import { shortAddress } from "@/lib/utils";

type MarketTokenTableProps = {
  tokens: MarketTokenRecord[];
  loading: boolean;
  error: string;
  hasFilters: boolean;
  onRetry: () => void;
  onClearFilters: () => void;
};

export function MarketTokenTable({
  tokens,
  loading,
  error,
  hasFilters,
  onRetry,
  onClearFilters
}: MarketTokenTableProps) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-line bg-white shadow-sm">
      <div className="hidden md:block">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <HeaderCell className="pl-4 text-left">Token</HeaderCell>
              <HeaderCell className="text-left">Source</HeaderCell>
              <HeaderCell className="text-left">Created</HeaderCell>
              <HeaderCell className="text-right">Price</HeaderCell>
              <HeaderCell className="text-right">24H</HeaderCell>
              <HeaderCell className="text-right">Volume</HeaderCell>
              <HeaderCell className="text-right">Liquidity</HeaderCell>
              <HeaderCell className="text-left">Status</HeaderCell>
              <HeaderCell className="pr-4 text-right">Action</HeaderCell>
            </tr>
          </thead>
          <tbody>
            {loading ? <SkeletonRows /> : null}
            {!loading && error ? <MessageRow message="Unable to load tokens." actionLabel="Retry" onAction={onRetry} /> : null}
            {!loading && !error && tokens.length === 0 ? (
              <MessageRow
                message={hasFilters ? "No tokens found." : "No market tokens available."}
                actionLabel={hasFilters ? "Clear Filters" : undefined}
                onAction={hasFilters ? onClearFilters : undefined}
              />
            ) : null}
            {!loading && !error
              ? tokens.map((token) => <MarketTokenTableRow key={`${token.chainId}-${token.address}`} token={token} />)
              : null}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-line md:hidden">
        {loading ? (
          Array.from({ length: 8 }).map((_, index) => <MobileSkeleton key={index} />)
        ) : error ? (
          <MobileMessage message="Unable to load tokens." actionLabel="Retry" onAction={onRetry} />
        ) : tokens.length === 0 ? (
          <MobileMessage
            message={hasFilters ? "No tokens found." : "No market tokens available."}
            actionLabel={hasFilters ? "Clear Filters" : undefined}
            onAction={hasFilters ? onClearFilters : undefined}
          />
        ) : (
          tokens.map((token) => <MarketTokenMobileRow key={`${token.chainId}-${token.address}`} token={token} />)
        )}
      </div>
    </section>
  );
}

function MarketTokenTableRow({ token }: { token: MarketTokenRecord }) {
  const status = token.tradable ? "TRADABLE" : token.marketStatus;
  const changeNumber = token.priceChange24h === null ? null : Number(token.priceChange24h);
  const hasMarketData = hasUsableMarketData(token);

  return (
    <tr className={`h-[64px] border-t border-line transition hover:bg-slate-50 ${hasMarketData ? "" : "opacity-70"}`}>
      <td className="min-w-0 py-3 pl-4 pr-3">
        <Link href={`/tokens/${token.address}`} className="flex min-w-0 items-center gap-3">
          <TokenLogo token={token} />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{token.name}</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-500">
              {token.symbol} · {shortAddress(token.address)}
            </p>
          </div>
        </Link>
      </td>
      <td className="px-3 py-3">
        <SourceBadge source={token.source} />
      </td>
      <td className="px-3 py-3 text-slate-600">{formatDate(token.createdAt)}</td>
      <MarketValueCell value={formatUsd(token.priceUsd)} />
      <td className={`px-3 py-3 text-right font-semibold ${changeClass(changeNumber)}`}>
        <span className={formatPercent(token.priceChange24h) === "N/A" ? "font-medium text-slate-400" : ""}>
          {formatMarketValue(formatPercent(token.priceChange24h))}
        </span>
      </td>
      <MarketValueCell value={formatUsd(token.volume24hUsd)} />
      <MarketValueCell value={formatUsd(token.liquidityUsd)} />
      <td className="px-3 py-3">
        <StatusBadge status={status} />
      </td>
      <td className="py-3 pl-3 pr-4 text-right">
        <Link
          href={`/tokens/${token.address}`}
          className="inline-flex h-9 items-center justify-center rounded-md border border-line bg-slate-50 px-3 text-xs font-semibold text-ink transition hover:border-baseBlue"
        >
          View
        </Link>
      </td>
    </tr>
  );
}

function MarketTokenMobileRow({ token }: { token: MarketTokenRecord }) {
  const status = token.tradable ? "TRADABLE" : token.marketStatus;
  const changeNumber = token.priceChange24h === null ? null : Number(token.priceChange24h);
  const hasMarketData = hasUsableMarketData(token);
  const price = formatUsd(token.priceUsd);
  const change = formatPercent(token.priceChange24h);

  return (
    <Link href={`/tokens/${token.address}`} className={`block px-4 py-3 transition hover:bg-slate-50 ${hasMarketData ? "" : "opacity-70"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <TokenLogo token={token} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">{token.symbol}</p>
            <p className="mt-0.5 truncate text-xs text-slate-600">{token.name}</p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className={`text-sm ${price === "N/A" ? "font-medium text-slate-400" : "font-semibold text-ink"}`}>
            {formatMarketValue(price)}
          </p>
          <p className={`mt-0.5 text-xs ${change === "N/A" ? "font-medium text-slate-400" : `font-semibold ${changeClass(changeNumber)}`}`}>
            {formatMarketValue(change)}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-500">
        <span>Vol {formatMarketValue(formatUsd(token.volume24hUsd))}</span>
        <span>Liq {formatMarketValue(formatUsd(token.liquidityUsd))}</span>
        {!hasMarketData ? <span className="font-medium text-slate-400">N/A market data</span> : null}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SourceBadge source={token.source} />
          <StatusBadge status={status} />
        </div>
        <span className="shrink-0 text-xs font-semibold text-baseBlue">View</span>
      </div>
    </Link>
  );
}

function TokenLogo({ token }: { token: MarketTokenRecord }) {
  if (token.logoUrl) {
    return (
      <img
        src={token.logoUrl}
        alt={`${token.name} logo`}
        className="h-8 w-8 shrink-0 rounded-md border border-line object-cover"
        onError={(event) => {
          event.currentTarget.style.display = "none";
        }}
      />
    );
  }

  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-600">
      {token.symbol.slice(0, 2).toUpperCase()}
    </div>
  );
}

function SourceBadge({ source }: { source: MarketTokenRecord["source"] }) {
  const label = source === "PLATFORM_CREATED" ? "Platform" : "External";
  const className = source === "PLATFORM_CREATED" ? "bg-blue-50 text-baseBlue" : "bg-slate-100 text-slate-600";

  return <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${className}`}>{label}</span>;
}

function StatusBadge({ status }: { status: MarketTokenRecord["marketStatus"] }) {
  return <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${statusClass(status)}`}>{statusLabel(status)}</span>;
}

function MarketValueCell({ value }: { value: string }) {
  const display = formatMarketValue(value);
  const isMissing = display === "N/A";

  return (
    <td className={`px-3 py-3 text-right ${isMissing ? "font-medium text-slate-400" : "font-semibold text-ink"}`}>
      {display}
    </td>
  );
}

function HeaderCell({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <th className={`h-10 px-3 py-2 ${className}`}>{children}</th>;
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 8 }).map((_, index) => (
        <tr key={index} className="h-[64px] border-t border-line">
          <td className="py-3 pl-4 pr-3">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-md bg-slate-100" />
              <div className="min-w-0 flex-1">
                <div className="h-3 w-36 rounded bg-slate-100" />
                <div className="mt-2 h-3 w-24 rounded bg-slate-100" />
              </div>
            </div>
          </td>
          {Array.from({ length: 8 }).map((__, cellIndex) => (
            <td key={cellIndex} className="px-3 py-3">
              <div className="ml-auto h-3 w-16 rounded bg-slate-100" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function MessageRow({
  message,
  actionLabel,
  onAction
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <tr className="border-t border-line">
      <td colSpan={9} className="px-4 py-5">
        <div className="flex items-center justify-between gap-4 text-sm font-semibold text-slate-600">
          <span>{message}</span>
          {actionLabel && onAction ? (
            <button
              type="button"
              className="rounded-md border border-line bg-slate-50 px-3 py-2 text-xs font-semibold text-ink transition hover:border-baseBlue"
              onClick={onAction}
            >
              {actionLabel}
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function MobileSkeleton() {
  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-md bg-slate-100" />
          <div>
            <div className="h-3 w-20 rounded bg-slate-100" />
            <div className="mt-2 h-3 w-32 rounded bg-slate-100" />
          </div>
        </div>
        <div className="h-3 w-16 rounded bg-slate-100" />
      </div>
      <div className="mt-3 h-3 w-44 rounded bg-slate-100" />
    </div>
  );
}

function MobileMessage({
  message,
  actionLabel,
  onAction
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-5 text-sm font-semibold text-slate-600">
      <span>{message}</span>
      {actionLabel && onAction ? (
        <button
          type="button"
          className="rounded-md border border-line bg-slate-50 px-3 py-2 text-xs font-semibold text-ink transition hover:border-baseBlue"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

function statusLabel(status: MarketTokenRecord["marketStatus"]) {
  if (status === "TRADABLE") {
    return "Tradable";
  }

  if (status === "NOT_TRADABLE") {
    return "Not Tradable";
  }

  return "No Market";
}

function statusClass(status: MarketTokenRecord["marketStatus"]) {
  if (status === "TRADABLE") {
    return "bg-green-100 text-green-700";
  }

  if (status === "NOT_TRADABLE") {
    return "bg-amber-100 text-amber-700";
  }

  return "bg-slate-100 text-slate-500";
}

function changeClass(value: number | null) {
  if (value === null || !Number.isFinite(value) || value === 0) {
    return "text-slate-500";
  }

  return value > 0 ? "text-green-700" : "text-red-600";
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
