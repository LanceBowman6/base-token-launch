"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isAddress } from "viem";
import { formatTokenAmount, shortAddress } from "@/lib/utils";

type PreviewToken = {
  address: string;
  name: string;
  symbol: string;
  totalSupply: string;
  decimals: number;
  chainId: number;
};

type Status = "idle" | "checking" | "ready" | "importing" | "already_exists" | "error";

export default function ImportPage() {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [preview, setPreview] = useState<PreviewToken | null>(null);
  const [existingAddress, setExistingAddress] = useState("");
  const [error, setError] = useState("");

  function updateAddress(value: string) {
    setAddress(value);
    setPreview(null);
    setExistingAddress("");
    setError("");
    setStatus("idle");
  }

  async function checkToken() {
    const trimmedAddress = address.trim();
    setError("");
    setPreview(null);
    setExistingAddress("");

    if (!isAddress(trimmedAddress)) {
      setStatus("error");
      setError("Invalid token address.");
      return;
    }

    setStatus("checking");

    try {
      const response = await fetch("/api/tokens/import/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: trimmedAddress })
      });
      const body = (await response.json().catch(() => null)) as {
        token?: PreviewToken;
        error?: string;
      } | null;

      if (response.status === 409 && body?.token?.address) {
        setExistingAddress(body.token.address);
        setStatus("already_exists");
        setError(body.error || "Token already exists.");
        return;
      }

      if (!response.ok || !body?.token) {
        throw new Error(body?.error || "This contract is not a valid ERC-20 token.");
      }

      setPreview(body.token);
      setStatus("ready");
    } catch (checkError) {
      setStatus("error");
      setError(checkError instanceof Error ? checkError.message : "Failed to check token.");
    }
  }

  async function importToken() {
    const trimmedAddress = address.trim();
    setError("");

    if (status !== "ready" || !preview || preview.address !== trimmedAddress.toLowerCase()) {
      setStatus("error");
      setError("Please check this token address before importing.");
      return;
    }

    setStatus("importing");

    try {
      const response = await fetch("/api/tokens/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: trimmedAddress })
      });
      const body = (await response.json().catch(() => null)) as {
        token?: { address: string };
        error?: string;
      } | null;

      if (response.status === 409 && body?.token?.address) {
        setExistingAddress(body.token.address);
        setStatus("already_exists");
        setError(body.error || "Token already exists.");
        return;
      }

      if (!response.ok || !body?.token?.address) {
        throw new Error(body?.error || "Failed to import token.");
      }

      router.push(`/tokens/${body.token.address}`);
    } catch (importError) {
      setStatus("ready");
      setError(importError instanceof Error ? importError.message : "Failed to import token.");
    }
  }

  return (
    <main className="mx-auto max-w-[1280px] px-6 py-8">
      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-baseBlue">Base Mainnet Import Terminal</p>
        <h1 className="mt-2 text-3xl font-semibold text-ink">Import Existing Token</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">Import an existing ERC-20 token from Base Mainnet.</p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-ink">Import Form</h2>
          <label className="mt-4 block">
            <span className="text-sm font-semibold text-ink">Token Contract Address</span>
            <input
              className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
              value={address}
              onChange={(event) => updateAddress(event.target.value)}
              placeholder="0x..."
            />
          </label>

          {status === "checking" ? <p className="mt-5 text-sm font-semibold text-slate-600">Checking token...</p> : null}
          {status === "already_exists" || status === "error" ? (
            <div className="mt-5 rounded-md border border-line bg-slate-50 p-4">
              <p className="text-sm font-semibold text-red-600">{error}</p>
              {existingAddress ? (
                <Link
                  href={`/tokens/${existingAddress}`}
                  className="mt-4 inline-flex rounded-md bg-baseBlue px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  View Token
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
              disabled={status === "checking" || status === "importing"}
              onClick={checkToken}
            >
              {status === "checking" ? "Checking" : "Check Token"}
            </button>
            {preview ? (
              <button
                type="button"
                className="rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:opacity-60"
                disabled={status !== "ready"}
                onClick={importToken}
              >
                {status === "importing" ? "Importing" : "Import Token"}
              </button>
            ) : null}
          </div>
        </section>

        <aside className="h-fit rounded-lg border border-line bg-white p-5 shadow-sm lg:sticky lg:top-24">
          <h2 className="text-lg font-semibold text-ink">Token Preview</h2>
          <div className="mt-4 grid gap-3">
            <PreviewField label="Address" value={address.trim() || "N/A"} />
            <PreviewField label="Chain" value="Base Mainnet" />
            <PreviewField label="ERC20 Check" value={status === "ready" || status === "already_exists" ? "PASS" : status === "checking" ? "Checking" : "N/A"} />
            <PreviewField label="Registry Status" value={status === "already_exists" ? "Already Registered" : preview ? "Ready to Import" : "Unchecked"} />
          </div>
        </aside>
      </div>

      {preview ? (
        <section className="mt-6 rounded-lg border border-line bg-white p-5 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">Validation Result</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <PreviewField label="Name" value={preview.name} />
            <PreviewField label="Symbol" value={preview.symbol} />
            <PreviewField label="Total Supply" value={formatTokenAmount(BigInt(preview.totalSupply), preview.decimals)} />
            <PreviewField label="Decimals" value={String(preview.decimals)} />
            <PreviewField label="Contract" value={shortAddress(preview.address)} />
            <PreviewField label="Network" value="Base Mainnet" />
          </div>
          {error ? <p className="mt-5 text-sm font-semibold text-red-600">{error}</p> : null}
        </section>
      ) : null}
    </main>
  );
}

function PreviewField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm text-ink">{value}</p>
    </div>
  );
}
