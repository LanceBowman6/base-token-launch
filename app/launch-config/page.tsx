"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { base } from "wagmi/chains";
import { useAccount, useConnect, useSignMessage, useSwitchChain } from "wagmi";
import { formatSupplyInput, shortAddress } from "@/lib/utils";

type LaunchStatus = "ALL" | "DRAFT" | "READY" | "CREATING" | "EXECUTED" | "FAILED";

type LaunchConfigRecord = {
  id: string;
  name: string;
  symbol: string;
  totalSupply: string;
  status: Exclude<LaunchStatus, "ALL"> | "CANCELLED";
  tokenAddress: string | null;
  transactionHash: string | null;
  createdAt: string;
  updatedAt: string;
  token: {
    address: string;
    transactionHash: string | null;
  } | null;
};

type LaunchConfigListResponse = {
  configs: LaunchConfigRecord[];
  total: number;
  totalPages: number;
  page: number;
  limit: number;
  stats: {
    total: number;
    draft: number;
    ready: number;
    creating: number;
    executed: number;
    failed: number;
  };
};

const LIMIT = 10;
const STATUSES: LaunchStatus[] = ["ALL", "DRAFT", "READY", "CREATING", "EXECUTED", "FAILED"];

export default function LaunchConfigListPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-[1440px] px-6 py-8">
          <StateCard message="Loading launch configurations..." />
        </main>
      }
    >
      <LaunchConfigListContent />
    </Suspense>
  );
}

function LaunchConfigListContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const [configs, setConfigs] = useState<LaunchConfigRecord[]>([]);
  const [stats, setStats] = useState<LaunchConfigListResponse["stats"]>({
    total: 0,
    draft: 0,
    ready: 0,
    creating: 0,
    executed: 0,
    failed: 0
  });
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const previousAddress = useRef<string | undefined>(undefined);

  const queryPage = parsePageParam(searchParams.get("page"));
  const queryStatus = parseStatusParam(searchParams.get("status"));
  const querySearch = searchParams.get("search") || "";
  const isBaseMainnet = chainId === base.id;
  const hasPrevious = queryPage > 1;
  const hasNext = queryPage < totalPages;

  useEffect(() => {
    const addressChanged = previousAddress.current !== address;
    previousAddress.current = address;

    setConfigs([]);
    setStats({ total: 0, draft: 0, ready: 0, creating: 0, executed: 0, failed: 0 });
    setTotal(0);
    setTotalPages(1);
    setError("");

    if (addressChanged && queryPage !== 1) {
      router.replace(pathname);
    }
  }, [address, pathname, queryPage, router]);

  useEffect(() => {
    let active = true;

    async function loadConfigs() {
      if (!isConnected || !address || !isBaseMainnet) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        await authenticate(address, signMessageAsync);
        const params = new URLSearchParams({
          page: String(queryPage),
          limit: String(LIMIT),
          status: queryStatus,
          search: querySearch
        });
        const response = await fetch(`/api/token-launch/config?${params.toString()}`);

        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "Launch configurations could not be loaded.");
        }

        const body = (await response.json()) as LaunchConfigListResponse;
        if (!active) {
          return;
        }

        setConfigs(body.configs);
        setTotal(body.total);
        setTotalPages(body.totalPages);
        setStats(body.stats);
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Launch configurations could not be loaded.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadConfigs();

    return () => {
      active = false;
    };
  }, [address, isBaseMainnet, isConnected, queryPage, querySearch, queryStatus, signMessageAsync]);

  const statItems = useMemo(
    () => [
      ["Total Launches", stats.total],
      ["Draft", stats.draft],
      ["Ready", stats.ready],
      ["Creating", stats.creating],
      ["Executed", stats.executed],
      ["Failed", stats.failed]
    ],
    [stats]
  );

  function updateQuery(next: { page?: number; status?: LaunchStatus; search?: string }) {
    const params = new URLSearchParams(searchParams.toString());
    const nextPage = next.page ?? 1;
    const nextStatus = next.status ?? queryStatus;
    const nextSearch = next.search ?? querySearch;

    if (nextPage > 1) {
      params.set("page", String(nextPage));
    } else {
      params.delete("page");
    }

    if (nextStatus !== "ALL") {
      params.set("status", nextStatus);
    } else {
      params.delete("status");
    }

    if (nextSearch.trim()) {
      params.set("search", nextSearch.trim());
    } else {
      params.delete("search");
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-baseBlue">Launch Management Console</p>
          <h1 className="mt-2 text-3xl font-semibold text-ink">Launch Configurations</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Manage saved token launch plans for your connected Base Mainnet wallet. This page reads platform database
            records only.
          </p>
          {isConnected && address ? <p className="mt-3 text-sm font-semibold text-ink">Wallet: {shortAddress(address)}</p> : null}
        </div>
        <Link
          href="/create"
          className="inline-flex rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
        >
          New Launch Config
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
          <p className="mt-3 text-sm text-slate-600">Please switch to Base Mainnet.</p>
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
          <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {statItems.map(([label, value]) => (
              <div key={label} className="rounded-lg border border-line bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-2 text-2xl font-semibold text-ink">{value}</p>
              </div>
            ))}
          </section>

          <section className="mt-5 rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="grid gap-4 md:grid-cols-[220px_1fr_auto]">
              <label className="block">
                <span className="text-sm font-semibold text-ink">Status</span>
                <select
                  className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                  value={queryStatus}
                  onChange={(event) => updateQuery({ status: event.target.value as LaunchStatus })}
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>
              <SearchBox initialValue={querySearch} onSearch={(search) => updateQuery({ search })} />
              <button
                type="button"
                className="self-end rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
                onClick={() => updateQuery({ status: "ALL", search: "", page: 1 })}
              >
                Clear
              </button>
            </div>
          </section>

          {loading ? (
            <StateCard message="Loading launch configurations..." />
          ) : error ? (
            <StateCard message={error} />
          ) : configs.length === 0 ? (
            <StateCard message="No launch configurations found." />
          ) : (
            <section className="mt-5 overflow-hidden rounded-lg border border-line bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Supply</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-4 py-3">Token Address</th>
                      <th className="px-4 py-3">Transaction Hash</th>
                      <th className="px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {configs.map((config) => {
                      const tokenAddress = config.tokenAddress || config.token?.address || "";
                      const transactionHash = config.transactionHash || config.token?.transactionHash || "";

                      return (
                        <tr key={config.id}>
                          <td className="px-4 py-4">
                            <p className="font-semibold text-ink">{config.name}</p>
                            <p className="text-xs font-semibold text-slate-500">{config.symbol}</p>
                          </td>
                          <td className="px-4 py-4">
                            <StatusPill status={config.status} />
                          </td>
                          <td className="px-4 py-4 text-slate-700">{formatSupplyInput(config.totalSupply)}</td>
                          <td className="px-4 py-4 text-slate-700">{new Date(config.createdAt).toLocaleString()}</td>
                          <td className="px-4 py-4 text-slate-700">{tokenAddress ? shortAddress(tokenAddress) : "N/A"}</td>
                          <td className="px-4 py-4 text-slate-700">
                            {transactionHash ? shortAddress(transactionHash) : "N/A"}
                          </td>
                          <td className="px-4 py-4">
                            <div className="flex flex-wrap gap-2">
                              <Link href={`/launch-config/${config.id}`} className="font-semibold text-baseBlue">
                                View
                              </Link>
                              {tokenAddress ? (
                                <Link href={`/tokens/${tokenAddress}`} className="font-semibold text-baseBlue">
                                  View Token
                                </Link>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="mt-8 flex items-center justify-center gap-3">
            <button
              type="button"
              className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!hasPrevious}
              onClick={() => updateQuery({ page: Math.max(queryPage - 1, 1) })}
            >
              Previous
            </button>
            <span className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink">
              {queryPage} / {Math.max(totalPages, 1)}
            </span>
            <button
              type="button"
              className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!hasNext}
              onClick={() => updateQuery({ page: queryPage + 1 })}
            >
              Next
            </button>
          </div>
          <p className="mt-4 text-center text-sm font-semibold text-slate-600">Filtered Launches: {total}</p>
        </>
      )}
    </main>
  );
}

function SearchBox({ initialValue, onSearch }: { initialValue: string; onSearch: (value: string) => void }) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  return (
    <label className="block">
      <span className="text-sm font-semibold text-ink">Search</span>
      <div className="mt-2 flex gap-2">
        <input
          className="w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Name, symbol, token address, transaction hash"
        />
        <button
          type="button"
          className="rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
          onClick={() => onSearch(value)}
        >
          Search
        </button>
      </div>
    </label>
  );
}

function StatusPill({ status }: { status: LaunchConfigRecord["status"] }) {
  return (
    <span className="inline-flex rounded-full border border-line bg-slate-50 px-3 py-1 text-xs font-semibold text-ink">
      {status}
    </span>
  );
}

function StateCard({ message }: { message: string }) {
  return (
    <section className="mt-8 rounded-lg border border-line bg-white p-8 text-sm font-semibold text-slate-700 shadow-sm">
      {message}
    </section>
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

function parseStatusParam(value: string | null): LaunchStatus {
  const status = (value || "ALL").toUpperCase();
  return STATUSES.includes(status as LaunchStatus) ? (status as LaunchStatus) : "ALL";
}
