"use client";

import Link from "next/link";
import { useState } from "react";
import { base } from "wagmi/chains";
import { useAccount, useConnect, useSwitchChain } from "wagmi";
import { TradeHistory } from "@/components/TradeHistory";
import { shortAddress } from "@/lib/utils";

export default function DashboardTradesPage() {
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const [side, setSide] = useState<"ALL" | "BUY" | "SELL">("ALL");
  const [token, setToken] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const isBaseMainnet = chainId === base.id;

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-baseBlue">Trading Terminal</p>
          <h1 className="mt-2 text-3xl font-semibold text-ink">Trade History</h1>
          {isConnected && address ? <p className="mt-3 text-sm font-semibold text-ink">Wallet: {shortAddress(address)}</p> : null}
        </div>
        <Link href="/dashboard" className="inline-flex rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue">
          My Tokens
        </Link>
        </div>
      </div>

      {!isConnected ? (
        <section className="mt-10 rounded-lg border border-line bg-white p-8 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">Please connect your wallet</h2>
          <button
            type="button"
            className="mt-6 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            disabled={isConnecting}
            onClick={() => connect({ connector: connectors[0] })}
          >
            {isConnecting ? "Connecting" : "Connect Wallet"}
          </button>
        </section>
      ) : !isBaseMainnet ? (
        <section className="mt-10 rounded-lg border border-line bg-white p-8 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">Wrong Network</h2>
          <p className="mt-3 text-sm text-slate-600">Please switch to Base Mainnet</p>
          <button
            type="button"
            className="mt-6 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            disabled={isSwitching}
            onClick={() => switchChain({ chainId: base.id })}
          >
            {isSwitching ? "Switching" : "Switch Network"}
          </button>
        </section>
      ) : (
        <section className="mt-6 rounded-lg border border-line bg-white p-5 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">My Trades</h2>
          <div className="mt-4 grid gap-3 lg:grid-cols-[140px_minmax(0,1fr)_160px_160px]">
            <label>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">Side</span>
              <select
                className="w-full rounded-md border border-line bg-white px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                value={side}
                onChange={(event) => setSide(event.target.value as "ALL" | "BUY" | "SELL")}
              >
                <option value="ALL">All</option>
                <option value="BUY">Buy</option>
                <option value="SELL">Sell</option>
              </select>
            </label>
            <label className="min-w-0">
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">Token</span>
              <input
                className="w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="Token address"
              />
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">From</span>
              <input
                type="date"
                className="w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            </label>
            <label>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">To</span>
              <input
                type="date"
                className="w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            </label>
          </div>
          <TradeHistory
            wallet={address}
            token={token.trim() || undefined}
            side={side}
            from={from || undefined}
            to={to || undefined}
            limit={20}
            showStats
          />
        </section>
      )}
    </main>
  );
}
