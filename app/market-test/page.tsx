"use client";

import { useState } from "react";

type MarketTokenResponse = {
  token?: {
    address: string;
    name: string;
    symbol: string;
    priceUsd: string | null;
    priceChange24h: string | null;
    volume24hUsd: string | null;
    liquidityUsd: string | null;
    fdvUsd: string | null;
    source: string;
    lastSyncedAt: string | null;
  };
  error?: string;
};

const DEFAULT_TOKEN = "0x50c5725949a6f0c72e6c4a641f24049a917db0cb";

export default function MarketTestPage() {
  const [address, setAddress] = useState(DEFAULT_TOKEN);
  const [result, setResult] = useState<MarketTokenResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadMarketData() {
    setLoading(true);
    setResult(null);

    try {
      const response = await fetch(`/api/market/tokens/${address.trim()}`);
      const body = (await response.json().catch(() => null)) as MarketTokenResponse | null;
      setResult(body || { error: "Market data could not be loaded." });
    } catch {
      setResult({ error: "Market data could not be loaded." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <p className="text-sm font-semibold uppercase tracking-wide text-baseBlue">Base Mainnet</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink">Market Data Test</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        Internal read-only page for validating cached Base market data. This page does not send transactions.
      </p>

      <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
        <label className="block">
          <span className="text-sm font-semibold text-ink">Token Address</span>
          <input
            className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="0x..."
          />
        </label>
        <button
          type="button"
          className="mt-5 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
          disabled={loading}
          onClick={loadMarketData}
        >
          {loading ? "Loading" : "Load Market Data"}
        </button>
      </section>

      {result?.error ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
          <p className="text-sm font-semibold text-red-600">{result.error}</p>
        </section>
      ) : null}

      {result?.token ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">{result.token.name}</h2>
          <p className="mt-1 text-sm font-semibold text-baseBlue">{result.token.symbol}</p>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <Info label="Price USD" value={result.token.priceUsd || "N/A"} />
            <Info label="24h Change" value={result.token.priceChange24h || "N/A"} />
            <Info label="24h Volume USD" value={result.token.volume24hUsd || "N/A"} />
            <Info label="Liquidity USD" value={result.token.liquidityUsd || "N/A"} />
            <Info label="FDV USD" value={result.token.fdvUsd || "N/A"} />
            <Info label="Source" value={result.token.source} />
            <Info label="Last Synced" value={result.token.lastSyncedAt || "N/A"} />
          </div>
        </section>
      ) : null}
    </main>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm text-ink">{value}</p>
    </div>
  );
}
