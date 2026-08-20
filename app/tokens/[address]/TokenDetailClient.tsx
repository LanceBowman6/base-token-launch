"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { base } from "wagmi/chains";
import { useAccount } from "wagmi";
import { CopyButton } from "@/components/CopyButton";
import { MarketChart } from "@/components/MarketChart";
import type { MarketTokenRecord } from "@/components/MarketTokenCard";
import { TradingPanel } from "@/components/TradingPanel";
import { TradingStatsPanel } from "@/components/TradingStatsPanel";
import { TradeHistory } from "@/components/TradeHistory";
import type { TokenRecord } from "@/components/TokenCard";
import { formatOptionalPercent, formatOptionalUsd } from "@/lib/market-data/format";
import { formatSupplyInput, shortAddress } from "@/lib/utils";

type MarketTokenResponse = {
  token: MarketTokenRecord;
  platform?: TokenRecord | null;
  pools?: MarketPoolRecord[];
  marketState?: {
    status: "TOKEN_ONLY" | "POOL_FOUND" | "MARKET_ACTIVE" | "MARKET_DATA_STALE";
    hasMarketToken: boolean;
    poolCount: number;
    hasFreshMarketData: boolean;
  };
  discovery?: {
    errorCode: string | null;
  } | null;
  tradableMarket?: {
    tradable: boolean;
    bestPool: TradablePoolCandidate | null;
    candidates: TradablePoolCandidate[];
  } | null;
};

type LoadStatus = "loading" | "ready" | "not_found" | "error";

type MarketPoolRecord = {
  address: string;
  dex: string;
  version: string | null;
  token0Address: string;
  token1Address: string;
  token0Symbol: string | null;
  token1Symbol: string | null;
  feeTier: number | null;
  priceUsd: string | null;
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  source: string;
  lastSyncedAt: string | null;
};

type TradablePoolCandidate = {
  poolAddress: string | null;
  token0Address: string | null;
  token1Address: string | null;
  feeTier: number;
  quoteToken: "USDC" | "WETH" | "OTHER";
  quoteTokenAddress: string;
  liquidity: string | null;
  sqrtPriceX96: string | null;
  tick: number | null;
  price: string | null;
  exists: boolean;
  initialized: boolean;
  tradable: boolean;
  status: string;
  errorCode: string | null;
};

function marketTokenToTokenRecord(record: MarketTokenRecord): TokenRecord {
  return {
    id: record.id,
    address: record.address,
    name: record.name,
    symbol: record.symbol,
    totalSupply: "0",
    decimals: record.decimals ?? 18,
    creatorAddress: null,
    factoryAddress: null,
    transactionHash: null,
    blockNumber: null,
    chainId: record.chainId,
    source: "IMPORTED",
    logoUrl: record.logoUrl,
    description: null,
    websiteUrl: null,
    twitterUrl: null,
    telegramUrl: null,
    discordUrl: null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

export function TokenDetailClient({ tokenAddress }: { tokenAddress: string }) {
  const validAddress = isAddress(tokenAddress);
  const { address, chainId, isConnected } = useAccount();
  const [token, setToken] = useState<TokenRecord | null>(null);
  const [marketToken, setMarketToken] = useState<MarketTokenRecord | null>(null);
  const [pools, setPools] = useState<MarketPoolRecord[]>([]);
  const [marketState, setMarketState] = useState<MarketTokenResponse["marketState"] | null>(null);
  const [tradableMarket, setTradableMarket] = useState<MarketTokenResponse["tradableMarket"] | null>(null);
  const [discoveryErrorCode, setDiscoveryErrorCode] = useState<string | null>(null);
  const [marketStatus, setMarketStatus] = useState<"loading" | "ready" | "unavailable">(
    validAddress ? "loading" : "unavailable"
  );
  const [status, setStatus] = useState<LoadStatus>(validAddress ? "loading" : "error");
  const [error, setError] = useState(validAddress ? "" : "Invalid Base token address.");
  const [reloadKey, setReloadKey] = useState(0);
  const [showPools, setShowPools] = useState(false);
  const [showAdvancedPools, setShowAdvancedPools] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadToken() {
      if (!validAddress) {
        setStatus("error");
        setError("Invalid Base token address.");
        return;
      }

      setStatus("loading");
      setError("");

      try {
        const marketResponse = await fetch(`/api/market/tokens/${tokenAddress}`);
        const marketBody = marketResponse.ok ? ((await marketResponse.json()) as MarketTokenResponse) : null;

        if (!marketResponse.ok || !marketBody?.token) {
          if (active) {
            if (marketResponse.status === 404) {
              setStatus("not_found");
            } else {
              setStatus("error");
              setError(marketBody ? "Failed to load token." : "Market data temporarily unavailable.");
            }
          }
          return;
        }

        if (active) {
          setToken(marketBody.platform || marketTokenToTokenRecord(marketBody.token));
          setMarketToken(marketBody?.token || null);
          setPools(marketBody?.pools || []);
          setMarketState(marketBody?.marketState || null);
          setTradableMarket(marketBody?.tradableMarket || null);
          setDiscoveryErrorCode(marketBody?.discovery?.errorCode || null);
          setMarketStatus(marketBody?.token ? "ready" : "unavailable");
          setStatus("ready");
        }
      } catch (loadError) {
        if (active) {
          setMarketStatus("unavailable");
          setError(loadError instanceof Error ? loadError.message : "Failed to load token.");
          setStatus("error");
        }
      }
    }

    loadToken();

    return () => {
      active = false;
    };
  }, [tokenAddress, validAddress, reloadKey]);

  if (!validAddress) {
    return <InvalidState message="Invalid Base token address." />;
  }

  if (status === "loading") {
    return <StateCard message="Loading token..." />;
  }

  if (status === "not_found") {
    return <InvalidState message="Token not found." />;
  }

  if (status === "error") {
    return (
      <StateCard message={error || "Failed to load token."}>
        <button
          type="button"
          className="mt-5 rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
          onClick={() => setReloadKey((value) => value + 1)}
        >
          Retry
        </button>
      </StateCard>
    );
  }

  if (!token) {
    return <InvalidState message="Token not found." />;
  }

  const createdDate = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(token.createdAt));
  const metadataLinks = [
    { label: "Website", value: token.websiteUrl },
    { label: "Twitter", value: token.twitterUrl },
    { label: "Telegram", value: token.telegramUrl },
    { label: "Discord", value: token.discordUrl }
  ].filter((link): link is { label: string; value: string } => Boolean(link.value && isSafeHttpUrl(link.value)));
  const hasProfile = Boolean(
    (token.logoUrl && isSafeHttpUrl(token.logoUrl)) ||
      token.description ||
      metadataLinks.length > 0
  );
  const isCreator = Boolean(
    isConnected &&
      chainId === base.id &&
      address &&
      token.creatorAddress &&
      token.creatorAddress.toLowerCase() === address.toLowerCase()
  );
  const sourceLabel = token.source === "PLATFORM_CREATED" ? "Platform" : "External";
  const marketChangeNumber = marketToken?.priceChange24h === null || marketToken?.priceChange24h === undefined
    ? null
    : Number(marketToken.priceChange24h);
  const marketChangeClass =
    marketChangeNumber === null || !Number.isFinite(marketChangeNumber)
      ? "text-slate-600"
      : marketChangeNumber >= 0
        ? "text-green-700"
        : "text-red-600";
  const marketPoolLabel = marketToken?.pool
    ? `${marketToken.pool.token0Symbol || "Token"} / ${marketToken.pool.token1Symbol || "Token"}`
    : "N/A";
  const marketDexLabel = marketToken?.pool
    ? [marketToken.pool.dex, marketToken.pool.version?.toUpperCase()].filter(Boolean).join(" ")
    : "N/A";
  const hasPools = pools.length > 0;
  const marketDataAvailable = Boolean(tradableMarket?.tradable || marketState?.status === "MARKET_ACTIVE");
  const bestTradablePool = tradableMarket?.bestPool || null;
  const marketCandidates = tradableMarket?.candidates || [];
  const routeStatus = bestTradablePool?.status || firstExistingCandidate(marketCandidates)?.status || (tradableMarket ? "POOL_NOT_FOUND" : null);
  const marketStatusLabel = routeStatus || marketState?.status || (marketToken?.hasMarketData ? "MARKET_ACTIVE" : "TOKEN_ONLY");
  const topPool = pools[0] || null;
  const poolCount = hasPools ? pools.length : marketCandidates.filter((candidate) => candidate.exists).length;
  const topPoolSummary = topPool
    ? `${formatPair(topPool)} · ${formatDexLabel(topPool)} · ${formatMarketUsd(topPool.liquidityUsd)} Liq · ${formatMarketUsd(topPool.volume24hUsd)} Vol`
    : bestTradablePool?.poolAddress
      ? `${bestTradablePool.quoteToken} ${formatFeeTier(bestTradablePool.feeTier)} · ${shortAddress(bestTradablePool.poolAddress)}`
      : "No liquidity pools found.";

  return (
    <div className="mt-5 space-y-5">
      <section className="rounded-lg border border-line bg-white px-5 py-4 shadow-sm">
        <div className="flex min-h-[96px] flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 gap-4">
            {token.logoUrl && isSafeHttpUrl(token.logoUrl) ? (
              <img
                src={token.logoUrl}
                alt={`${token.name} logo`}
                className="h-14 w-14 shrink-0 rounded-lg border border-line object-cover"
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-lg font-semibold text-slate-600">
                {token.symbol.slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words text-2xl font-semibold text-ink">{token.name}</h2>
                <p className="text-lg font-semibold text-baseBlue">{token.symbol}</p>
                <span className="rounded-md bg-green-100 px-2 py-1 text-xs font-semibold text-green-700">
                  Verified
                </span>
                <span className="rounded-md bg-blue-50 px-2 py-1 text-xs font-semibold text-baseBlue">
                  {sourceLabel}
                </span>
                <span className={`rounded-md px-2 py-1 text-xs font-semibold ${tradableMarket?.tradable ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                  {formatTradableLabel(routeStatus, tradableMarket?.tradable)}
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                  Base
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Contract</span>
                <span className="text-sm font-semibold text-slate-600">{shortAddress(token.address)}</span>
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
          <div className="flex shrink-0 flex-wrap gap-2">
            {isCreator ? (
              <Link
                href={`/tokens/${token.address}/edit`}
                className="rounded-md bg-baseBlue px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Edit Metadata
              </Link>
            ) : null}
            <div className="rounded-md bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700">
              Base Mainnet
              <span className="ml-2 text-slate-500">Chain ID 8453</span>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px] xl:items-start">
        <div className="min-w-0">
          <MarketChart tokenAddress={token.address} hasMarketData={marketDataAvailable} />
        </div>
        <aside className="min-w-0 xl:sticky xl:top-[88px]">
          <TradingPanel
            tokenAddress={token.address}
            tokenSymbol={token.symbol}
            tokenDecimals={token.decimals}
            hasMarketData={marketDataAvailable}
          />
        </aside>
      </section>

      <section className="rounded-lg border border-line bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StripMetric label="Price" value={marketToken ? formatMarketUsd(marketToken.priceUsd) : "N/A"} />
          <StripMetric label="24h Change" value={marketToken ? formatMarketPercent(marketToken.priceChange24h) : "N/A"} valueClassName={marketChangeClass} />
          <StripMetric label="Liquidity" value={marketToken ? formatMarketUsd(marketToken.liquidityUsd) : "N/A"} />
          <StripMetric label="24h Volume" value={marketToken ? formatMarketUsd(marketToken.volume24hUsd) : "N/A"} />
          <StripMetric label="Status" value={formatTradableLabel(routeStatus, tradableMarket?.tradable)} valueClassName={tradableMarket?.tradable ? "text-green-700" : "text-slate-600"} />
          <StripMetric label="Best Pool" value={bestTradablePool?.poolAddress ? shortAddress(bestTradablePool.poolAddress) : "N/A"} href={bestTradablePool?.poolAddress ? `https://basescan.org/address/${bestTradablePool.poolAddress}` : undefined} />
        </div>
        {marketStatus === "loading" ? (
          <p className="mt-3 text-sm text-slate-600">Loading market data...</p>
        ) : !marketToken ? (
          <p className="mt-3 text-sm text-slate-600">Market data unavailable.</p>
        ) : null}
      </section>

      <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-xl font-semibold text-ink">Liquidity Pools</h3>
              <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                {poolCount} pools
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-600">Top Pool: {topPoolSummary}</p>
          </div>
          <button
            type="button"
            className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
            onClick={() => setShowPools((value) => !value)}
          >
            {showPools ? "Hide" : "Show"}
          </button>
        </div>
        {!hasPools && marketCandidates.length === 0 ? (
          <p className="mt-4 rounded-md border border-line bg-slate-50 p-3 text-sm font-semibold text-slate-600">No liquidity pools found.</p>
        ) : null}
        {showPools && hasPools ? (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-3 pr-4 font-semibold">Pool</th>
                  <th className="py-3 pr-4 font-semibold">Pair</th>
                  <th className="py-3 pr-4 font-semibold">DEX</th>
                  <th className="py-3 pr-4 font-semibold">Fee</th>
                  <th className="py-3 pr-4 font-semibold">Liquidity</th>
                  <th className="py-3 pr-4 font-semibold">24h Volume</th>
                  <th className="py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {pools.map((pool) => (
                  <tr key={pool.address} className="border-b border-line last:border-0">
                    <td className="py-4 pr-4">
                      <a
                        href={`https://basescan.org/address/${pool.address}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-baseBlue"
                      >
                        {shortAddress(pool.address)}
                      </a>
                    </td>
                    <td className="py-4 pr-4 text-slate-700">{formatPair(pool)}</td>
                    <td className="py-4 pr-4 font-semibold text-ink">{formatDexLabel(pool)}</td>
                    <td className="py-4 pr-4 text-slate-700">{formatFeeTier(pool.feeTier)}</td>
                    <td className="py-4 pr-4 text-slate-700">{formatMarketUsd(pool.liquidityUsd)}</td>
                    <td className="py-4 pr-4 text-slate-700">{formatMarketUsd(pool.volume24hUsd)}</td>
                    <td className="py-4">
                      <span className="rounded-md bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">Active</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4">
              <button
                type="button"
                className="rounded-md border border-line bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:border-baseBlue"
                onClick={() => setShowAdvancedPools((value) => !value)}
              >
                {showAdvancedPools ? "Hide Advanced Details" : "Show Advanced Details"}
              </button>
            </div>
            {showAdvancedPools ? (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {pools.map((pool) => (
                  <div key={`advanced-${pool.address}`} className="rounded-md border border-line bg-slate-50 p-4">
                    <Info label="Pool" value={pool.address} />
                    <Info className="mt-3" label="Token0" value={`${pool.token0Symbol || "Token"} · ${pool.token0Address}`} />
                    <Info className="mt-3" label="Token1" value={`${pool.token1Symbol || "Token"} · ${pool.token1Address}`} />
                    <Info className="mt-3" label="Source" value={pool.source || "N/A"} />
                    <Info className="mt-3" label="Last Synced" value={pool.lastSyncedAt ? new Date(pool.lastSyncedAt).toLocaleString() : "N/A"} />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : showPools && marketCandidates.length > 0 ? (
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {marketCandidates.filter((candidate) => candidate.exists).map((candidate) => (
              <div key={`${candidate.poolAddress}-${candidate.feeTier}`} className="rounded-md border border-line bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-ink">{candidate.quoteToken} {formatFeeTier(candidate.feeTier)}</p>
                    <p className="mt-1 text-xs font-semibold text-slate-500">{candidate.poolAddress ? shortAddress(candidate.poolAddress) : "N/A"}</p>
                  </div>
                  <span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${candidate.tradable ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                    {candidate.tradable ? "Tradable" : candidate.status}
                  </span>
                </div>
                {showAdvancedPools ? (
                  <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                    <Info label="Raw Liquidity" value={candidate.liquidity || "-"} />
                    <Info label="Tick" value={candidate.tick === null ? "-" : String(candidate.tick)} />
                    <Info label="sqrtPriceX96" value={candidate.sqrtPriceX96 || "-"} />
                    <Info label="Initialized" value={candidate.initialized ? "Yes" : "No"} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-xl font-semibold text-ink">Recent Trades</h3>
            <Link href={`/dashboard/trades?token=${token.address}`} className="text-sm font-semibold text-baseBlue">
              View all trades
            </Link>
          </div>
          <TradeHistory token={token.address} limit={8} compact />
        </div>

        <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
          <h3 className="text-xl font-semibold text-ink">Token Profile</h3>
          {hasProfile ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-start gap-4">
                {token.logoUrl && isSafeHttpUrl(token.logoUrl) ? (
                  <img
                    src={token.logoUrl}
                    alt={`${token.name} logo`}
                    className="h-14 w-14 rounded-lg border border-line object-cover"
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                    }}
                  />
                ) : null}
                {token.description ? (
                  <p className="line-clamp-6 whitespace-pre-wrap text-sm leading-6 text-slate-600">{token.description}</p>
                ) : null}
              </div>
              {metadataLinks.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {metadataLinks.map((link) => (
                    <a
                      key={link.label}
                      href={link.value}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-md border border-line bg-white px-3 py-2 text-xs font-semibold text-baseBlue transition hover:border-baseBlue"
                    >
                      {link.label}
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 rounded-md border border-line bg-slate-50 p-3 text-sm text-slate-600">No platform metadata has been added yet.</p>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xl font-semibold text-ink">Compact Details</h3>
          <button
            type="button"
            className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
            onClick={() => setShowDetails((value) => !value)}
          >
            {showDetails ? "Hide" : "Show"}
          </button>
        </div>
        {showDetails ? (
          <div className="mt-4 grid gap-5 xl:grid-cols-2">
            <div>
              <h4 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Token Information</h4>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Info label="Name" value={token.name} />
                <Info label="Symbol" value={token.symbol} />
                <Info
                  label={token.source === "PLATFORM_CREATED" ? "Total Supply - Platform" : "Total Supply"}
                  value={
                    token.source === "PLATFORM_CREATED"
                      ? formatSupplyInput(token.totalSupply)
                      : token.totalSupply === "0"
                        ? "Unavailable"
                        : token.totalSupply
                  }
                />
                <Info label="Decimals" value={String(token.decimals)} />
                <Info label="Token Source" value={sourceLabel} />
                <Info label="Created" value={createdDate} />
                <Info
                  label="Created Block"
                  value={token.blockNumber || "N/A"}
                  href={token.blockNumber ? `https://basescan.org/block/${token.blockNumber}` : undefined}
                />
                <Info label="Network" value="Base Mainnet" />
              </div>
            </div>
            <div>
              <h4 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Addresses</h4>
              <div className="mt-3 grid gap-3">
                <AddressRow label="Token Contract" value={token.address} href={`https://basescan.org/address/${token.address}`} />
                <AddressRow
                  label="Creator"
                  value={token.creatorAddress}
                  href={token.creatorAddress ? `https://basescan.org/address/${token.creatorAddress}` : undefined}
                  linkLabel="View Address"
                />
                <AddressRow
                  label="Factory"
                  value={token.factoryAddress}
                  href={token.factoryAddress ? `https://basescan.org/address/${token.factoryAddress}` : undefined}
                />
                <AddressRow
                  label="Transaction"
                  value={token.transactionHash}
                  href={token.transactionHash ? `https://basescan.org/tx/${token.transactionHash}` : undefined}
                  linkLabel="View Transaction"
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {showDetails && token.source === "PLATFORM_CREATED" ? (
        <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
          <h3 className="text-xl font-semibold text-ink">Platform Launch</h3>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <Info label="Creator" value={token.creatorAddress ? shortAddress(token.creatorAddress) : "N/A"} href={token.creatorAddress ? `https://basescan.org/address/${token.creatorAddress}` : undefined} />
            <Info label="Factory" value={token.factoryAddress ? shortAddress(token.factoryAddress) : "N/A"} href={token.factoryAddress ? `https://basescan.org/address/${token.factoryAddress}` : undefined} />
            <Info label="Transaction" value={token.transactionHash ? shortAddress(token.transactionHash) : "N/A"} href={token.transactionHash ? `https://basescan.org/tx/${token.transactionHash}` : undefined} />
            <Info label="Block" value={token.blockNumber || "N/A"} href={token.blockNumber ? `https://basescan.org/block/${token.blockNumber}` : undefined} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

function isSafeHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function formatPair(pool: MarketPoolRecord) {
  return `${pool.token0Symbol || "Token"} / ${pool.token1Symbol || "Token"}`;
}

function formatDexLabel(pool: Pick<MarketPoolRecord, "dex" | "version">) {
  return [pool.dex, pool.version?.toUpperCase()].filter(Boolean).join(" ") || "N/A";
}

function formatFeeTier(feeTier: number | null | undefined) {
  if (feeTier === null || feeTier === undefined) {
    return "N/A";
  }

  return `${feeTier / 10000}%`;
}

function firstExistingCandidate(candidates: TradablePoolCandidate[]) {
  return candidates.find((candidate) => candidate.exists) || null;
}

function formatTradableLabel(status: string | null, tradable: boolean | undefined) {
  if (tradable) {
    return "Tradable";
  }

  if (status === "NO_LIQUIDITY") {
    return "Not Tradable";
  }

  if (status === "POOL_UNINITIALIZED") {
    return "Pool Uninitialized";
  }

  if (status === "RPC_UNAVAILABLE") {
    return "Temporarily Unavailable";
  }

  return "No Market";
}

function formatMarketUsd(value: string | null | undefined) {
  return formatOptionalUsd(value);
}

function formatMarketPercent(value: string | null | undefined) {
  return formatOptionalPercent(value);
}

function StateCard({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
      <p className="text-sm font-semibold text-slate-700">{message}</p>
      {children}
    </section>
  );
}

function InvalidState({ message }: { message: string }) {
  return (
    <StateCard message={message}>
      <Link
        href="/tokens"
        className="mt-5 inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
      >
        Back to Tokens
      </Link>
    </StateCard>
  );
}

function Info({
  label,
  value,
  href,
  valueClassName = "text-ink",
  className = ""
}: {
  label: string;
  value: string;
  href?: string;
  valueClassName?: string;
  className?: string;
}) {
  return (
    <div className={`rounded-md border border-line bg-slate-50 p-4 ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="mt-1 block break-all text-sm font-semibold text-baseBlue">
          {value}
        </a>
      ) : (
        <p className={`mt-1 break-all text-sm ${valueClassName}`}>{value}</p>
      )}
    </div>
  );
}

function StripMetric({
  label,
  value,
  href,
  valueClassName = "text-ink"
}: {
  label: string;
  value: string;
  href?: string;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0 border-r border-line pr-3 last:border-r-0">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="mt-1 block truncate text-sm font-semibold text-baseBlue">
          {value}
        </a>
      ) : (
        <p className={`mt-1 truncate text-sm font-semibold ${valueClassName}`}>{value}</p>
      )}
    </div>
  );
}

function AddressRow({
  label,
  value,
  href,
  linkLabel = "View on BaseScan"
}: {
  label: string;
  value: string | null;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-ink">{value ? shortAddress(value) : "N/A"}</span>
        {value ? <CopyButton value={value} /> : null}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-baseBlue transition hover:border-baseBlue"
          >
            {linkLabel}
          </a>
        ) : null}
      </div>
    </div>
  );
}
