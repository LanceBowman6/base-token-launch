"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CopyButton } from "@/components/CopyButton";
import { formatSupplyInput, formatTokenAmount, shortAddress } from "@/lib/utils";

export type TokenRecord = {
  id: string;
  address: string;
  name: string;
  symbol: string;
  totalSupply: string;
  decimals: number;
  creatorAddress: string | null;
  factoryAddress: string | null;
  transactionHash: string | null;
  blockNumber: string | null;
  chainId: number;
  source: "PLATFORM_CREATED" | "IMPORTED";
  logoUrl: string | null;
  description: string | null;
  websiteUrl: string | null;
  twitterUrl: string | null;
  telegramUrl: string | null;
  discordUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export function TokenCard({ token, showEditLink = false }: { token: TokenRecord; showEditLink?: boolean }) {
  const router = useRouter();
  const createdDate = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(token.createdAt));
  const isPlatformCreatedToken = token.source === "PLATFORM_CREATED";
  const sourceLabel = token.source === "PLATFORM_CREATED" ? "Platform Created" : "Imported";
  const displaySupply = isPlatformCreatedToken
    ? formatSupplyInput(token.totalSupply)
    : formatTokenAmount(BigInt(token.totalSupply), token.decimals);

  return (
    <Link
      href={`/tokens/${token.address}`}
      className="rounded-lg border border-line bg-white p-4 shadow-sm transition hover:border-baseBlue hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-ink">{token.name}</h2>
          <p className="mt-1 text-sm font-semibold text-baseBlue">{token.symbol}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className="rounded-md bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            Base Mainnet
          </span>
          <span className="rounded-md bg-blue-50 px-3 py-1 text-xs font-semibold text-baseBlue">
            {sourceLabel}
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-3">
        <Field label="Total Supply" value={displaySupply} />
        <AddressField label="Contract" value={token.address} href={`https://basescan.org/address/${token.address}`} />
        <AddressField label="Creator" value={token.creatorAddress} />
        <AddressField
          label="Transaction"
          value={token.transactionHash}
          href={token.transactionHash ? `https://basescan.org/tx/${token.transactionHash}` : undefined}
          linkLabel="View Transaction"
        />
        <Field label="Created" value={createdDate} />
      </div>
      {showEditLink ? (
        <button
          type="button"
          className="mt-5 inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-baseBlue transition hover:border-baseBlue"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            router.push(`/tokens/${token.address}/edit`);
          }}
        >
          Edit Metadata
        </button>
      ) : null}
    </Link>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function AddressField({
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
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink">{value ? shortAddress(value) : "N/A"}</span>
        {value ? <CopyButton value={value} /> : null}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-baseBlue transition hover:border-baseBlue"
            onClick={(event) => event.stopPropagation()}
          >
            {linkLabel}
          </a>
        ) : null}
      </div>
    </div>
  );
}
