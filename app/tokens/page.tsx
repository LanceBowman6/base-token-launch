"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { FormEvent } from "react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { MarketTokenTable } from "@/components/MarketTokenTable";
import type { MarketTokenRecord } from "@/components/MarketTokenCard";
import { sortTokensForDisplay } from "@/components/marketTokenDisplay";

type TokenListResponse = {
  tokens: MarketTokenRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

const LIMIT = 20;
const SOURCE_OPTIONS = [
  { value: "ALL", label: "All" },
  { value: "PLATFORM_CREATED", label: "Platform" },
  { value: "EXTERNAL", label: "External" },
  { value: "TRADABLE", label: "Tradable" }
] as const;
const SORT_OPTIONS = [
  { value: "trending", label: "Trending" },
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "name_asc", label: "Name A-Z" },
  { value: "name_desc", label: "Name Z-A" },
  { value: "volume_24h", label: "Volume 24h" },
  { value: "liquidity", label: "Liquidity" },
  { value: "price_change_24h", label: "Price Change" }
] as const;
const RANKING_TABS = [
  { label: "24h Volume", sort: "volume_24h" },
  { label: "Trending", sort: "trending" },
  { label: "Top Gainers", sort: "price_change_24h" },
  { label: "Top Liquidity", sort: "liquidity" },
  { label: "New", sort: "newest" }
] as const;

export default function TokensPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-[1440px] px-6 py-8">
          <div className="h-10 w-56 rounded bg-slate-100" />
          <div className="mt-4 h-12 rounded-lg border border-line bg-white" />
          <div className="mt-4 overflow-hidden rounded-lg border border-line bg-white">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="h-14 border-b border-line px-4 py-3 last:border-0">
                <div className="h-3 w-2/3 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        </main>
      }
    >
      <TokensPageContent />
    </Suspense>
  );
}

function TokensPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryPage = parsePageParam(searchParams.get("page"));
  const querySearch = searchParams.get("search") || "";
  const querySource = parseSourceParam(searchParams.get("source"));
  const querySort = parseSortParam(searchParams.get("sort"));
  const [tokens, setTokens] = useState<MarketTokenRecord[]>([]);
  const [searchInput, setSearchInput] = useState(querySearch);
  const [total, setTotal] = useState(0);
  const [apiTotalPages, setApiTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const totalPages = useMemo(() => Math.max(apiTotalPages, 1), [apiTotalPages]);
  const hasPrevious = queryPage > 1;
  const hasNext = queryPage < totalPages;
  const hasFilters = Boolean(querySearch.trim()) || querySource !== "ALL" || querySort !== "trending";
  const activeTab = RANKING_TABS.find((tab) => tab.sort === querySort) || RANKING_TABS[1];
  const displayTokens = useMemo(() => sortTokensForDisplay(tokens, querySort), [querySort, tokens]);

  useEffect(() => {
    setSearchInput(querySearch);
  }, [querySearch]);

  useEffect(() => {
    let active = true;

    async function loadTokens() {
      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          page: String(queryPage),
          limit: String(LIMIT),
          source: querySource,
          sort: querySort
        });

        if (querySearch.trim()) {
          params.set("search", querySearch.trim());
        }

        const response = await fetch(`/api/market/tokens?${params.toString()}`, { cache: "no-store" });

        if (!response.ok) {
          throw new Error(querySearch ? "Failed to search tokens." : "Failed to load tokens.");
        }

        const body = (await response.json()) as TokenListResponse;

        if (!active) {
          return;
        }

        setTokens(body.tokens);
        setTotal(body.total);
        setApiTotalPages(body.totalPages);
      } catch (loadError) {
        if (!active) {
          return;
        }

        setError(loadError instanceof Error ? loadError.message : "Failed to load tokens.");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadTokens();

    return () => {
      active = false;
    };
  }, [queryPage, querySearch, querySource, querySort, reloadKey]);

  function updateQuery(nextSearch: string, nextSource: string, nextSort: string, nextPage: number) {
    const params = new URLSearchParams();

    if (nextSearch.trim()) {
      params.set("search", nextSearch.trim());
    }

    if (nextSource !== "ALL") {
      params.set("source", nextSource);
    }

    if (nextSort !== "trending") {
      params.set("sort", nextSort);
    }

    if (nextPage > 1 || nextSearch.trim() || nextSource !== "ALL" || nextSort !== "trending") {
      params.set("page", String(nextPage));
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateQuery(searchInput, querySource, querySort, 1);
  }

  function clearFilters() {
    setSearchInput("");
    updateQuery("", "ALL", "trending", 1);
  }

  function retry() {
    setReloadKey((value) => value + 1);
  }

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Explore Tokens</h1>
          <p className="mt-1 text-sm text-slate-600">Base Mainnet market discovery</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold text-slate-600">
            Total Tokens: <span className="text-ink">{total}</span>
          </span>
          <Link
            href="/create"
            className="inline-flex h-10 items-center rounded-md bg-baseBlue px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Create Token
          </Link>
        </div>
      </div>

      <form
        className="mt-4 rounded-lg border border-line bg-white p-3 shadow-sm"
        onSubmit={submitSearch}
      >
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_150px_170px_96px_auto]">
          <label className="min-w-0">
            <input
              className="h-11 w-full rounded-md border border-line px-3 text-sm outline-none transition focus:border-baseBlue"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              maxLength={120}
              placeholder="Search by name, symbol or address..."
            />
          </label>
          <label>
            <select
              className="h-11 w-full rounded-md border border-line bg-white px-3 text-sm outline-none transition focus:border-baseBlue"
              value={querySource}
              onChange={(event) => updateQuery(querySearch, event.target.value, querySort, 1)}
              aria-label="Source"
            >
              {SOURCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <select
              className="h-11 w-full rounded-md border border-line bg-white px-3 text-sm outline-none transition focus:border-baseBlue"
              value={querySort}
              onChange={(event) => updateQuery(querySearch, querySource, event.target.value, 1)}
              aria-label="Sort"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="h-11 rounded-md bg-baseBlue px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Search
          </button>
          <div className="flex items-center">
            {hasFilters ? (
              <button
                type="button"
                className="h-11 rounded-md border border-line bg-slate-50 px-4 text-sm font-semibold text-ink transition hover:border-baseBlue"
                onClick={clearFilters}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      </form>

      <section className="mt-4 rounded-lg border border-line bg-white p-3 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-2 overflow-x-auto">
            {RANKING_TABS.map((tab) => {
              const active = tab.sort === activeTab.sort;
              return (
                <button
                  key={tab.sort}
                  type="button"
                  className={`h-9 shrink-0 rounded-md px-3 text-sm font-semibold transition ${
                    active ? "bg-baseBlue text-white" : "bg-slate-50 text-slate-600 hover:text-ink"
                  }`}
                  onClick={() => updateQuery(querySearch, querySource, tab.sort, 1)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-3 text-xs font-semibold text-slate-500">
            <span>{total} results</span>
            <span>Page {queryPage} / {totalPages}</span>
            <button
              type="button"
              className="rounded-md border border-line bg-slate-50 px-3 py-2 text-xs font-semibold text-ink transition hover:border-baseBlue"
              onClick={retry}
            >
              Refresh
            </button>
          </div>
        </div>
      </section>

      {hasFilters ? (
        <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
          {querySearch ? <span className="rounded-md bg-slate-100 px-3 py-1">Search: {querySearch}</span> : null}
          {querySource !== "ALL" ? (
            <span className="rounded-md bg-blue-50 px-3 py-1 text-baseBlue">
              Source: {SOURCE_OPTIONS.find((option) => option.value === querySource)?.label}
            </span>
          ) : null}
          {querySort !== "trending" ? (
            <span className="rounded-md bg-slate-100 px-3 py-1">
              Sort: {SORT_OPTIONS.find((option) => option.value === querySort)?.label}
            </span>
          ) : null}
        </div>
      ) : null}

      <MarketTokenTable
        tokens={displayTokens}
        loading={loading}
        error={error}
        hasFilters={hasFilters}
        onRetry={retry}
        onClearFilters={clearFilters}
      />

      {!loading && !error && tokens.length > 0 ? (
        <>
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              type="button"
              className="h-10 rounded-md border border-line bg-white px-4 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!hasPrevious}
              onClick={() => updateQuery(querySearch, querySource, querySort, Math.max(queryPage - 1, 1))}
            >
              Previous
            </button>
            <span className="inline-flex h-10 items-center rounded-md border border-line bg-white px-4 text-sm font-semibold text-ink">
              {queryPage} / {totalPages}
            </span>
            <button
              type="button"
              className="h-10 rounded-md border border-line bg-white px-4 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!hasNext}
              onClick={() => updateQuery(querySearch, querySource, querySort, queryPage + 1)}
            >
              Next
            </button>
          </div>
        </>
      ) : null}
    </main>
  );
}

function parseSourceParam(value: string | null) {
  if (value === "PLATFORM_CREATED" || value === "EXTERNAL" || value === "TRADABLE") {
    return value;
  }

  if (value === "IMPORTED") {
    return "EXTERNAL";
  }

  return "ALL";
}

function parsePageParam(value: string | null) {
  const page = Number(value || "1");
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

function parseSortParam(value: string | null) {
  if (
    value === "newest" ||
    value === "oldest" ||
    value === "trending" ||
    value === "name_asc" ||
    value === "name_desc" ||
    value === "volume_24h" ||
    value === "liquidity" ||
    value === "price_change_24h"
  ) {
    return value;
  }

  return "trending";
}
