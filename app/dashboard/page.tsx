"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { base } from "wagmi/chains";
import { useAccount, useConnect, useSignMessage, useSwitchChain } from "wagmi";
import { TokenCard, type TokenRecord } from "@/components/TokenCard";
import { TradeHistory } from "@/components/TradeHistory";
import { TradingStatsPanel } from "@/components/TradingStatsPanel";
import { shortAddress } from "@/lib/utils";

type TokenListResponse = {
  tokens: TokenRecord[];
  total: number;
  page: number;
  limit: number;
};

type LaunchStatsResponse = {
  stats: {
    total: number;
    draft: number;
    ready: number;
    creating: number;
    executed: number;
    failed: number;
  };
};

const LIMIT = 20;

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-[1440px] px-6 py-8">
          <div className="rounded-lg border border-line bg-white p-8 text-sm font-semibold text-slate-600 shadow-sm">
            Loading your tokens...
          </div>
        </main>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

function DashboardContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryPage = parsePageParam(searchParams.get("page"));
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [launchStats, setLaunchStats] = useState<LaunchStatsResponse["stats"]>({
    total: 0,
    draft: 0,
    ready: 0,
    creating: 0,
    executed: 0,
    failed: 0
  });
  const [launchError, setLaunchError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const previousAddress = useRef<string | undefined>(undefined);

  const isBaseMainnet = chainId === base.id;
  const totalPages = useMemo(() => Math.max(Math.ceil(total / LIMIT), 1), [total]);
  const hasPrevious = queryPage > 1;
  const hasNext = queryPage < totalPages;

  useEffect(() => {
    const addressChanged = previousAddress.current !== address;
    previousAddress.current = address;

    setTokens([]);
    setTotal(0);
    setLaunchStats({ total: 0, draft: 0, ready: 0, creating: 0, executed: 0, failed: 0 });
    setError("");
    setLaunchError("");

    if (addressChanged && queryPage !== 1) {
      router.replace(pathname);
    }
  }, [address, pathname, queryPage, router]);

  useEffect(() => {
    let active = true;

    async function loadDashboardData() {
      if (!isConnected || !isBaseMainnet || !address) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          creator: address,
          page: String(queryPage),
          limit: String(LIMIT)
        });
        const response = await fetch(`/api/tokens?${params.toString()}`);

        if (!response.ok) {
          throw new Error("Failed to load your tokens.");
        }

        await authenticate(address, signMessageAsync);
        const [body, launchResponse] = await Promise.all([
          response.json() as Promise<TokenListResponse>,
          fetch("/api/token-launch/config?limit=5")
        ]);

        let nextLaunchStats = { total: 0, draft: 0, ready: 0, creating: 0, executed: 0, failed: 0 };
        let nextLaunchError = "";
        if (launchResponse.ok) {
          const launchBody = (await launchResponse.json()) as LaunchStatsResponse;
          nextLaunchStats = launchBody.stats;
        } else {
          nextLaunchError = "Launch stats could not be loaded.";
        }

        if (!active) {
          return;
        }

        setTokens(body.tokens);
        setTotal(body.total);
        setLaunchStats(nextLaunchStats);
        setLaunchError(nextLaunchError);
      } catch (loadError) {
        if (!active) {
          return;
        }

        setError(loadError instanceof Error ? loadError.message : "Failed to load your tokens.");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadDashboardData();

    return () => {
      active = false;
    };
  }, [address, isBaseMainnet, isConnected, queryPage, reloadKey, signMessageAsync]);

  function goToPage(nextPage: number) {
    const params = new URLSearchParams();

    if (nextPage > 1) {
      params.set("page", String(nextPage));
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function retry() {
    setReloadKey((value) => value + 1);
  }

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-baseBlue">Account Terminal</p>
          <h1 className="mt-2 text-3xl font-semibold text-ink">Dashboard</h1>
          <p className="mt-2 text-sm text-slate-600">
            Tokens created by your connected wallet and indexed by this platform.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/launch-config"
            className="inline-flex rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
          >
            My Launches
          </Link>
          <Link
            href="/dashboard/trades"
            className="inline-flex rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
          >
            My Trades
          </Link>
          <Link
            href="/create"
            className="inline-flex rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Create Token
          </Link>
        </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <LaunchStat label="Wallet" value={isConnected && address ? shortAddress(address) : "Not connected"} />
          <LaunchStat label="Chain" value={isBaseMainnet ? "Base 8453" : chainId ? `Chain ${chainId}` : "N/A"} />
          <LaunchStat label="My Tokens" value={total} />
          <LaunchStat label="Executed Launches" value={launchStats.executed} />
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
        <>
          <div className="mt-6">
            <TradingStatsPanel
              endpoint={`/api/trading/stats?range=all&wallet=${address}`}
              title="My Trading Activity"
              emptyText="No trading activity yet."
            />
          </div>

          <section className="mt-6 rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-ink">My Launches</h2>
              <Link href="/launch-config" className="text-sm font-semibold text-baseBlue">
                Manage launches
              </Link>
            </div>
            {launchError ? <p className="mt-4 text-sm font-semibold text-red-600">{launchError}</p> : null}
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <LaunchStat label="Total" value={launchStats.total} />
              <LaunchStat label="Draft" value={launchStats.draft} />
              <LaunchStat label="Ready" value={launchStats.ready} />
              <LaunchStat label="Creating" value={launchStats.creating} />
              <LaunchStat label="Executed" value={launchStats.executed} />
              <LaunchStat label="Failed" value={launchStats.failed} />
            </div>
          </section>

          <section className="mt-6 rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold text-ink">My Trades</h2>
              <Link href="/dashboard/trades" className="text-sm font-semibold text-baseBlue">
                View all trades
              </Link>
            </div>
            <TradeHistory wallet={address} limit={5} compact />
          </section>

          {loading ? (
            <div className="mt-10 rounded-lg border border-line bg-white p-8 text-sm font-semibold text-slate-600 shadow-sm">
              Loading your tokens...
            </div>
          ) : error ? (
            <section className="mt-10 rounded-lg border border-line bg-white p-8 shadow-sm">
              <p className="text-sm font-semibold text-red-600">Failed to load your tokens.</p>
              <button
                type="button"
                className="mt-5 rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
                onClick={retry}
              >
                Retry
              </button>
            </section>
          ) : tokens.length === 0 ? (
            <section className="mt-10 rounded-lg border border-line bg-white p-8 shadow-sm">
              <h2 className="text-xl font-semibold text-ink">No tokens yet.</h2>
              <Link
                href="/create"
                className="mt-6 inline-flex rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Create your first token
              </Link>
            </section>
          ) : (
            <>
              <p className="mt-8 text-sm font-semibold text-ink">Total Tokens: {total}</p>
              <section className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {tokens.map((token) => (
                  <TokenCard key={token.id} token={token} showEditLink />
                ))}
              </section>

              <div className="mt-8 flex items-center justify-center gap-3">
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!hasPrevious}
                  onClick={() => goToPage(Math.max(queryPage - 1, 1))}
                >
                  Previous
                </button>
                <span className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink">
                  {queryPage}
                </span>
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!hasNext}
                  onClick={() => goToPage(queryPage + 1)}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}

function LaunchStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-lg font-semibold text-ink">{value}</p>
    </div>
  );
}

async function authenticate(address: string, signMessageAsync: (input: { message: string }) => Promise<`0x${string}`>) {
  const nonceResponse = await fetch("/api/auth/nonce", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address })
  });

  if (!nonceResponse.ok) {
    throw new Error("Could not start wallet authentication.");
  }

  const nonceBody = (await nonceResponse.json()) as { nonce: string; message: string };
  const signature = await signMessageAsync({ message: nonceBody.message });
  const sessionResponse = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address,
      nonce: nonceBody.nonce,
      signature
    })
  });

  if (!sessionResponse.ok) {
    const body = (await sessionResponse.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "Wallet authentication failed.");
  }
}

function parsePageParam(value: string | null) {
  const page = Number(value || "1");
  return Number.isInteger(page) && page >= 1 ? page : 1;
}
