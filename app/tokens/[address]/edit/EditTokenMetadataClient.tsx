"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { base } from "wagmi/chains";
import { useAccount, useConnect, useSignMessage, useSwitchChain } from "wagmi";
import type { TokenRecord } from "@/components/TokenCard";

type TokenResponse = {
  token: TokenRecord;
};

type FormState = {
  logoUrl: string;
  description: string;
  websiteUrl: string;
  twitterUrl: string;
  telegramUrl: string;
  discordUrl: string;
};

type LoadStatus = "loading" | "ready" | "not_found" | "error";

const emptyForm: FormState = {
  logoUrl: "",
  description: "",
  websiteUrl: "",
  twitterUrl: "",
  telegramUrl: "",
  discordUrl: ""
};

export function EditTokenMetadataClient({ tokenAddress }: { tokenAddress: string }) {
  const router = useRouter();
  const validAddress = isAddress(tokenAddress);
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const [token, setToken] = useState<TokenRecord | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [status, setStatus] = useState<LoadStatus>(validAddress ? "loading" : "error");
  const [error, setError] = useState(validAddress ? "" : "Invalid token address.");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadToken() {
      if (!validAddress) {
        setStatus("error");
        setError("Invalid token address.");
        return;
      }

      setStatus("loading");
      setError("");

      try {
        const response = await fetch(`/api/tokens/${tokenAddress}`);

        if (response.status === 404) {
          if (active) {
            setStatus("not_found");
          }
          return;
        }

        if (!response.ok) {
          throw new Error("Failed to load token.");
        }

        const body = (await response.json()) as TokenResponse;
        if (active) {
          setToken(body.token);
          setForm({
            logoUrl: body.token.logoUrl || "",
            description: body.token.description || "",
            websiteUrl: body.token.websiteUrl || "",
            twitterUrl: body.token.twitterUrl || "",
            telegramUrl: body.token.telegramUrl || "",
            discordUrl: body.token.discordUrl || ""
          });
          setStatus("ready");
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Failed to load token.");
          setStatus("error");
        }
      }
    }

    loadToken();

    return () => {
      active = false;
    };
  }, [tokenAddress, validAddress]);

  const isBaseMainnet = chainId === base.id;
  const isCreator = Boolean(
    token &&
      address &&
      token.creatorAddress &&
      token.creatorAddress.toLowerCase() === address.toLowerCase()
  );

  function updateField(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function validateForm() {
    if (form.description.length > 1000) {
      return "Description must be 1000 characters or fewer.";
    }

    for (const [field, value] of Object.entries(form)) {
      if (field === "description" || !value.trim()) {
        continue;
      }

      const errorMessage = validateHttpUrl(value, field);
      if (errorMessage) {
        return errorMessage;
      }
    }

    return "";
  }

  async function authenticate() {
    if (!address) {
      throw new Error("Please connect your wallet.");
    }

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

  async function saveMetadata() {
    setSaveError("");
    const validationError = validateForm();

    if (validationError) {
      setSaveError(validationError);
      return;
    }

    setSaving(true);

    try {
      await authenticate();
      const response = await fetch(`/api/tokens/${tokenAddress}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Metadata could not be saved.");
      }

      router.push(`/tokens/${tokenAddress}`);
      router.refresh();
    } catch (saveFailure) {
      setSaveError(saveFailure instanceof Error ? saveFailure.message : "Metadata could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!validAddress) {
    return <StateCard message="Invalid token address." tokenAddress={tokenAddress} />;
  }

  if (status === "loading") {
    return <StateCard message="Loading token..." tokenAddress={tokenAddress} />;
  }

  if (status === "not_found") {
    return <StateCard message="Token not found." tokenAddress={tokenAddress} />;
  }

  if (status === "error") {
    return <StateCard message={error || "Failed to load token."} tokenAddress={tokenAddress} />;
  }

  if (!isConnected) {
    return (
      <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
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
    );
  }

  if (!isBaseMainnet) {
    return (
      <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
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
    );
  }

  if (!isCreator) {
    return (
      <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-ink">You are not authorized to edit this token.</h2>
        <Link
          href={`/tokens/${tokenAddress}`}
          className="mt-6 inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
        >
          Back to Token
        </Link>
      </section>
    );
  }

  return (
    <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
      <div className="grid gap-5">
        <MetadataInput label="Logo URL" value={form.logoUrl} onChange={(value) => updateField("logoUrl", value)} />
        <label className="block">
          <span className="text-sm font-semibold text-ink">Description</span>
          <textarea
            className="mt-2 min-h-36 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
            value={form.description}
            maxLength={1000}
            onChange={(event) => updateField("description", event.target.value)}
          />
          <span className="mt-1 block text-xs text-slate-500">{form.description.length}/1000</span>
        </label>
        <MetadataInput label="Website URL" value={form.websiteUrl} onChange={(value) => updateField("websiteUrl", value)} />
        <MetadataInput label="Twitter URL" value={form.twitterUrl} onChange={(value) => updateField("twitterUrl", value)} />
        <MetadataInput label="Telegram URL" value={form.telegramUrl} onChange={(value) => updateField("telegramUrl", value)} />
        <MetadataInput label="Discord URL" value={form.discordUrl} onChange={(value) => updateField("discordUrl", value)} />
      </div>

      {saveError ? <p className="mt-5 text-sm font-semibold text-red-600">{saveError}</p> : null}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
          disabled={saving}
          onClick={saveMetadata}
        >
          {saving ? "Saving" : "Save Changes"}
        </button>
        <Link
          href={`/tokens/${tokenAddress}`}
          className="rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
        >
          Cancel
        </Link>
      </div>
    </section>
  );
}

function MetadataInput({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-ink">{label}</span>
      <input
        className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="https://..."
      />
    </label>
  );
}

function StateCard({ message, tokenAddress }: { message: string; tokenAddress: string }) {
  return (
    <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
      <p className="text-sm font-semibold text-slate-700">{message}</p>
      <Link
        href={`/tokens/${tokenAddress}`}
        className="mt-5 inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
      >
        Back to Token
      </Link>
    </section>
  );
}

function validateHttpUrl(value: string, field: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return `${field} must use http or https.`;
    }
  } catch {
    return `${field} must be a valid URL.`;
  }

  return "";
}
