import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getBaseScanTxUrl, normalizeTradeHash } from "@/lib/tradeValidation";
import { formatTokenAmount, shortAddress } from "@/lib/utils";

export default async function TradeDetailPage({
  params
}: {
  params: Promise<{ transactionHash: string }>;
}) {
  const { transactionHash } = await params;

  let trade = null;
  let error = "";

  try {
    trade = await prisma.trade.findUnique({
      where: {
        transactionHash: normalizeTradeHash(transactionHash)
      }
    });
  } catch {
    error = "Invalid transaction hash.";
  }

  if (error || !trade) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12">
        <Link href="/dashboard/trades" className="inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue">
          Back to Trades
        </Link>
        <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
          <p className="text-sm font-semibold text-red-600">{error || "Trade not found."}</p>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Link href="/dashboard/trades" className="inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue">
        Back to Trades
      </Link>
      <p className="mt-8 text-sm font-semibold uppercase tracking-wide text-baseBlue">Base Mainnet</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink">Trade Detail</h1>

      <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <Info label="Side" value={trade.side} />
          <Info label="Token" value={`${trade.tokenSymbol} ${shortAddress(trade.tokenAddress)}`} href={`/tokens/${trade.tokenAddress}`} internal />
          <Info label="Wallet" value={trade.walletAddress} href={`https://basescan.org/address/${trade.walletAddress}`} />
          <Info label="Input Token" value={`${trade.inputTokenSymbol} ${shortAddress(trade.inputTokenAddress)}`} />
          <Info label="Output Token" value={`${trade.outputTokenSymbol} ${shortAddress(trade.outputTokenAddress)}`} />
          <Info label="Amount In" value={formatTradeAmount(trade.amountIn, trade.inputTokenSymbol)} />
          <Info label="Amount Out" value={trade.amountOut ? formatTradeAmount(trade.amountOut, trade.outputTokenSymbol) : "N/A"} />
          <Info label="Status" value={trade.status} />
          <Info label="Transaction Hash" value={trade.transactionHash} href={getBaseScanTxUrl(trade.transactionHash)} />
          <Info label="Block" value={trade.blockNumber || "N/A"} href={trade.blockNumber ? `https://basescan.org/block/${trade.blockNumber}` : undefined} />
          <Info label="Timestamp" value={trade.timestamp ? trade.timestamp.toISOString() : "N/A"} />
          <Info label="Chain" value={`Base Mainnet (${trade.chainId})`} />
          <Info label="Route" value={formatRoute(trade.route)} />
        </div>
      </section>
    </main>
  );
}

function Info({
  label,
  value,
  href,
  internal = false
}: {
  label: string;
  value: string;
  href?: string;
  internal?: boolean;
}) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      {href && internal ? (
        <Link href={href} className="mt-1 block break-all text-sm font-semibold text-baseBlue">
          {value}
        </Link>
      ) : href ? (
        <a href={href} target="_blank" rel="noreferrer" className="mt-1 block break-all text-sm font-semibold text-baseBlue">
          {value}
        </a>
      ) : (
        <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
      )}
    </div>
  );
}

function formatTradeAmount(value: string, symbol: string) {
  try {
    return `${formatTokenAmount(BigInt(value), symbol === "USDC" ? 6 : 18)} ${symbol}`;
  } catch {
    return `${value} ${symbol}`;
  }
}

function formatRoute(route: unknown) {
  if (!route || typeof route !== "object") {
    return "N/A";
  }

  const value = route as { type?: string; router?: string };
  return [value.type || "unknown", value.router ? shortAddress(value.router) : null].filter(Boolean).join(" via ");
}
