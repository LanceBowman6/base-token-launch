"use client";

import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { isAddress } from "viem";
import { base } from "wagmi/chains";
import { useAccount, useConnect, useSignMessage, useSwitchChain } from "wagmi";
import { TOKEN_FACTORY_ADDRESS } from "@/lib/contracts";
import {
  TOKEN_DECIMALS,
  UNISWAP_V3_DEX,
  USDC_ADDRESS,
  VALID_PRICE_DIRECTIONS,
  VALID_FEE_TIERS,
  WETH_ADDRESS
} from "@/lib/tokenLaunchConfigValidation";
import { formatSupplyInput, shortAddress } from "@/lib/utils";

type RewardConfig = {
  platformPercentage: string;
  creatorPercentage: string;
  communityPercentage: string;
};

type LiquidityConfig = {
  quoteToken: string;
  feeTier: string;
  tokenLiquidity: string;
  quoteLiquidity: string;
  initialPrice: string;
  priceDirection: "QUOTE_PER_TOKEN" | "TOKEN_PER_QUOTE";
};

type AirdropRecipient = {
  address: string;
  amount: string;
};

type SavedConfig = {
  id: string;
  status: string;
};

const emptyRewards: RewardConfig = {
  platformPercentage: "0",
  creatorPercentage: "0",
  communityPercentage: "0"
};

const emptyLiquidity: LiquidityConfig = {
  quoteToken: USDC_ADDRESS,
  feeTier: "100",
  tokenLiquidity: "",
  quoteLiquidity: "",
  initialPrice: "",
  priceDirection: "QUOTE_PER_TOKEN"
};

const emptyRecipient: AirdropRecipient = {
  address: "",
  amount: ""
};

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isPositiveInteger(value: string) {
  return /^[0-9]+$/.test(value.trim()) && BigInt(value.trim()) > 0n;
}

function parseWholeTokenAmount(value: string) {
  const text = value.trim();
  if (!text || !/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(text)) {
    return 0n;
  }

  return BigInt(text.split(".")[0] || "0");
}

function isPositiveDecimal(value: string) {
  const text = value.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(text)) {
    return false;
  }

  const [wholeText, fractionText = ""] = text.split(".");
  return BigInt(wholeText) > 0n || BigInt(fractionText || "0") > 0n;
}

function getQuoteTokenLabel(address: string) {
  return address.toLowerCase() === WETH_ADDRESS ? "WETH" : "USDC";
}

function getPriceDirectionLabel(direction: LiquidityConfig["priceDirection"]) {
  return direction === "QUOTE_PER_TOKEN" ? "1 Token = X Quote" : "X Token = 1 Quote";
}

function parsePercentageBasisPoints(value: string) {
  const text = value.trim() || "0";
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(text)) {
    return null;
  }

  const [wholeText, fractionText = ""] = text.split(".");
  const basisPoints = BigInt(wholeText) * 10000n + BigInt((fractionText + "0000").slice(0, 4));
  return basisPoints <= 1000000n ? basisPoints : null;
}

export default function CreatePage() {
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();

  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [totalSupply, setTotalSupply] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [description, setDescription] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [twitterUrl, setTwitterUrl] = useState("");
  const [telegramUrl, setTelegramUrl] = useState("");
  const [discordUrl, setDiscordUrl] = useState("");
  const [rewardsEnabled, setRewardsEnabled] = useState(false);
  const [rewards, setRewards] = useState<RewardConfig>(emptyRewards);
  const [liquidityEnabled, setLiquidityEnabled] = useState(false);
  const [liquidity, setLiquidity] = useState<LiquidityConfig>(emptyLiquidity);
  const [airdropEnabled, setAirdropEnabled] = useState(false);
  const [recipients, setRecipients] = useState<AirdropRecipient[]>([{ ...emptyRecipient }]);
  const [status, setStatus] = useState<"DRAFT" | "READY">("DRAFT");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedConfig, setSavedConfig] = useState<SavedConfig | null>(null);

  const isBaseMainnet = chainId === base.id;
  const totalSupplyText = totalSupply.trim();
  const factoryAddress = TOKEN_FACTORY_ADDRESS;
  const isFactoryConfigured = Boolean(factoryAddress && isAddress(factoryAddress));

  const allocation = useMemo(() => {
    const total = isPositiveInteger(totalSupplyText) ? BigInt(totalSupplyText) : 0n;
    const rewardBps =
      (parsePercentageBasisPoints(rewards.platformPercentage) ?? 0n) +
      (parsePercentageBasisPoints(rewards.creatorPercentage) ?? 0n) +
      (parsePercentageBasisPoints(rewards.communityPercentage) ?? 0n);
    const rewardAmount = rewardsEnabled ? (total * rewardBps) / 1000000n : 0n;
    const liquidityAmount = liquidityEnabled ? parseWholeTokenAmount(liquidity.tokenLiquidity) : 0n;
    const airdropAmount = airdropEnabled
      ? recipients.reduce((sum, recipient) => sum + parseWholeTokenAmount(recipient.amount), 0n)
      : 0n;
    const allocated = rewardAmount + liquidityAmount + airdropAmount;

    return {
      total,
      rewards: rewardAmount,
      liquidity: liquidityAmount,
      airdrop: airdropAmount,
      remaining: allocated <= total ? total - allocated : 0n,
      overAllocated: total > 0n && allocated > total
    };
  }, [airdropEnabled, liquidity.tokenLiquidity, liquidityEnabled, recipients, rewards, rewardsEnabled, totalSupplyText]);

  function updateReward(field: keyof RewardConfig, value: string) {
    setRewards((current) => ({ ...current, [field]: value.trim() }));
  }

  function updateLiquidity(field: keyof LiquidityConfig, value: string) {
    setLiquidity((current) => ({ ...current, [field]: value.trim() }));
  }

  function updateRecipient(index: number, field: keyof AirdropRecipient, value: string) {
    setRecipients((current) =>
      current.map((recipient, recipientIndex) =>
        recipientIndex === index ? { ...recipient, [field]: value.trim() } : recipient
      )
    );
  }

  function addRecipient() {
    setRecipients((current) => [...current, { ...emptyRecipient }]);
  }

  function removeRecipient(index: number) {
    setRecipients((current) => (current.length === 1 ? [{ ...emptyRecipient }] : current.filter((_, i) => i !== index)));
  }

  function validateClientForm() {
    if (!name.trim()) {
      return "Token name cannot be empty.";
    }

    if (!/^[A-Z0-9]{1,12}$/.test(symbol.trim().toUpperCase())) {
      return "Symbol must be 1-12 uppercase letters or numbers.";
    }

    if (!isPositiveInteger(totalSupplyText)) {
      return "Total supply must be a positive whole number.";
    }

    if (description.length > 1000) {
      return "Description must be 1000 characters or fewer.";
    }

    const rewardValues = [
      rewards.platformPercentage,
      rewards.creatorPercentage,
      rewards.communityPercentage
    ];
    const rewardBps = rewardValues.map(parsePercentageBasisPoints);
    if (rewardsEnabled && rewardBps.some((value) => value === null)) {
      return "Reward percentages must be between 0 and 100.";
    }

    const rewardTotal = rewardBps.reduce<bigint>((sum, value) => sum + (value ?? 0n), 0n);
    if (rewardsEnabled && rewardTotal > 1000000n) {
      return "Reward percentages must not exceed 100%.";
    }

    if (liquidityEnabled) {
      if (![USDC_ADDRESS, WETH_ADDRESS].includes(liquidity.quoteToken.toLowerCase())) {
        return "Liquidity quote token must be USDC or WETH.";
      }

      if (!VALID_FEE_TIERS.includes(Number(liquidity.feeTier) as 100 | 500 | 3000 | 10000)) {
        return "Liquidity fee tier must be 100, 500, 3000, or 10000.";
      }

      if (parseWholeTokenAmount(liquidity.tokenLiquidity) <= 0n || parseWholeTokenAmount(liquidity.quoteLiquidity) <= 0n) {
        return "Liquidity token and quote amounts must be greater than 0.";
      }

      if (!isPositiveDecimal(liquidity.initialPrice)) {
        return "Initial price must be greater than 0.";
      }

      if (!VALID_PRICE_DIRECTIONS.includes(liquidity.priceDirection)) {
        return "Initial price direction is invalid.";
      }
    }

    if (allocation.overAllocated) {
      return "Configured allocation must not exceed total supply.";
    }

    if (airdropEnabled) {
      const activeRecipients = recipients.filter((recipient) => recipient.address || recipient.amount);
      if (activeRecipients.length === 0) {
        return "Airdrop requires at least one recipient.";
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

  async function saveConfiguration() {
    setFormError("");

    const validationError = validateClientForm();
    if (validationError) {
      setFormError(validationError);
      return null;
    }

    if (!isConnected) {
      setFormError("Please connect your wallet.");
      return null;
    }

    if (!isBaseMainnet) {
      setFormError("Please switch to Base Mainnet.");
      return null;
    }

    setSaving(true);

    try {
      await authenticate();
      const response = await fetch("/api/token-launch/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chainId: base.id,
          name,
          symbol,
          totalSupply,
          decimals: TOKEN_DECIMALS,
          logoUrl,
          description,
          websiteUrl,
          twitterUrl,
          telegramUrl,
          discordUrl,
          rewardsEnabled,
          liquidityEnabled,
          airdropEnabled,
          status,
          rewardsConfig: rewardsEnabled ? rewards : null,
          liquidityConfig: liquidityEnabled
            ? {
                quoteToken: liquidity.quoteToken,
                dex: UNISWAP_V3_DEX,
                feeTier: Number(liquidity.feeTier),
                tokenLiquidity: liquidity.tokenLiquidity,
                quoteLiquidity: liquidity.quoteLiquidity,
                initialPrice: liquidity.initialPrice,
                priceDirection: liquidity.priceDirection
              }
            : null,
          airdropConfig: airdropEnabled
            ? {
                recipients: recipients.filter((recipient) => recipient.address || recipient.amount)
              }
            : null
        })
      });

      const body = (await response.json().catch(() => null)) as { config?: SavedConfig; error?: string } | null;
      if (!response.ok || !body?.config) {
        throw new Error(body?.error || "Configuration could not be saved.");
      }

      setSavedConfig(body.config);
      return body.config;
    } catch (error) {
      setFormError(getErrorMessage(error));
      return null;
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="mb-6 rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-baseBlue">Base Mainnet Deploy Console</p>
            <h1 className="mt-2 text-3xl font-semibold leading-tight text-ink">Create Token Configuration</h1>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-md border border-line bg-slate-50 px-3 py-2 text-slate-600">Chain 8453</span>
            <span className="rounded-md border border-line bg-slate-50 px-3 py-2 text-slate-600">18 Decimals</span>
            <span className="rounded-md border border-line bg-slate-50 px-3 py-2 text-slate-600">Manual Launch</span>
          </div>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
          Configure a Base token launch package and save it for launch management. This screen stores your plan only;
          token creation, liquidity, airdrop, approve, and swap actions remain wallet-confirmed in later steps.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="space-y-5">
          <Panel title="Token">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Logo URL" value={logoUrl} onChange={setLogoUrl} placeholder="https://..." />
              <Field label="Token Name" value={name} onChange={setName} placeholder="My Token" />
              <Field
                label="Token Symbol"
                value={symbol}
                onChange={(value) => setSymbol(value.toUpperCase())}
                placeholder="MTK"
              />
              <Field
                label="Total Supply"
                value={totalSupply}
                onChange={(value) => setTotalSupply(value.trim())}
                placeholder="1000000"
                inputMode="numeric"
              />
              <InfoBox label="Decimals" value="18" note="Fixed by token contract" />
            </div>
          </Panel>

          <Panel title="Socials">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Website URL" value={websiteUrl} onChange={setWebsiteUrl} placeholder="https://..." />
              <Field label="Twitter URL" value={twitterUrl} onChange={setTwitterUrl} placeholder="https://..." />
              <Field label="Telegram URL" value={telegramUrl} onChange={setTelegramUrl} placeholder="https://..." />
              <Field label="Discord URL" value={discordUrl} onChange={setDiscordUrl} placeholder="https://..." />
              <label className="block md:col-span-2">
                <span className="text-sm font-semibold text-ink">Description</span>
                <textarea
                  className="mt-2 min-h-28 w-full rounded-md border border-line bg-slate-50 px-3 py-3 text-sm outline-none transition placeholder:text-slate-500 focus:border-baseBlue"
                  value={description}
                  maxLength={1000}
                  onChange={(event) => setDescription(event.target.value)}
                />
                <span className="mt-1 block text-xs text-slate-500">{description.length}/1000</span>
              </label>
            </div>
          </Panel>

          <Panel title="Launch Settings">
            <div className="grid gap-3 md:grid-cols-3">
              <Toggle label="Enable Rewards" checked={rewardsEnabled} onChange={setRewardsEnabled} />
              <Toggle label="Enable Liquidity" checked={liquidityEnabled} onChange={setLiquidityEnabled} />
              <Toggle label="Enable Airdrop" checked={airdropEnabled} onChange={setAirdropEnabled} />
            </div>
          </Panel>

          <Panel title="Rewards">
            <Toggle label="Enable Rewards" checked={rewardsEnabled} onChange={setRewardsEnabled} />
            {rewardsEnabled ? (
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <Field
                  label="Platform Rewards %"
                  value={rewards.platformPercentage}
                  onChange={(value) => updateReward("platformPercentage", value)}
                  placeholder="0"
                />
                <Field
                  label="Creator Rewards %"
                  value={rewards.creatorPercentage}
                  onChange={(value) => updateReward("creatorPercentage", value)}
                  placeholder="0"
                />
                <Field
                  label="Community Rewards %"
                  value={rewards.communityPercentage}
                  onChange={(value) => updateReward("communityPercentage", value)}
                  placeholder="0"
                />
              </div>
            ) : null}
            <p className="mt-4 text-sm text-slate-600">Rewards are saved as configuration only.</p>
          </Panel>

          <Panel title="Liquidity Pool">
            <Toggle label="Enable Liquidity" checked={liquidityEnabled} onChange={setLiquidityEnabled} />
            {liquidityEnabled ? (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-semibold text-ink">Quote Token</span>
                  <select
                    className="mt-2 w-full rounded-md border border-line bg-slate-50 px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                    value={liquidity.quoteToken}
                    onChange={(event) => updateLiquidity("quoteToken", event.target.value)}
                  >
                    <option value={USDC_ADDRESS}>USDC</option>
                    <option value={WETH_ADDRESS}>WETH</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-ink">Uniswap V3 Fee Tier</span>
                  <select
                    className="mt-2 w-full rounded-md border border-line bg-slate-50 px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                    value={liquidity.feeTier}
                    onChange={(event) => updateLiquidity("feeTier", event.target.value)}
                  >
                    <option value="100">0.01%</option>
                    <option value="500">0.05%</option>
                    <option value="3000">0.30%</option>
                    <option value="10000">1%</option>
                  </select>
                </label>
                <Field
                  label="Initial Price"
                  value={liquidity.initialPrice}
                  onChange={(value) => updateLiquidity("initialPrice", value)}
                  placeholder="0.01"
                  inputMode="decimal"
                />
                <label className="block">
                  <span className="text-sm font-semibold text-ink">Initial Price Direction</span>
                  <select
                    className="mt-2 w-full rounded-md border border-line bg-slate-50 px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                    value={liquidity.priceDirection}
                    onChange={(event) =>
                      updateLiquidity("priceDirection", event.target.value as LiquidityConfig["priceDirection"])
                    }
                  >
                    <option value="QUOTE_PER_TOKEN">1 Token = X Quote</option>
                    <option value="TOKEN_PER_QUOTE">X Token = 1 Quote</option>
                  </select>
                </label>
                <Field
                  label="Initial Token Liquidity"
                  value={liquidity.tokenLiquidity}
                  onChange={(value) => updateLiquidity("tokenLiquidity", value)}
                  placeholder="10000"
                />
                <Field
                  label="Initial Quote Liquidity"
                  value={liquidity.quoteLiquidity}
                  onChange={(value) => updateLiquidity("quoteLiquidity", value)}
                  placeholder="100"
                />
              </div>
            ) : null}
            <p className="mt-4 text-sm text-slate-600">Liquidity will be added later by a user-confirmed wallet action.</p>
          </Panel>

          <Panel title="Airdrop">
            <Toggle label="Enable Airdrop" checked={airdropEnabled} onChange={setAirdropEnabled} />
            {airdropEnabled ? (
              <div className="mt-4 space-y-3">
                {recipients.map((recipient, index) => (
                  <div key={index} className="grid gap-3 rounded-md border border-line bg-slate-50 p-4 md:grid-cols-[1fr_180px_auto]">
                    <Field
                      label="Recipient Address"
                      value={recipient.address}
                      onChange={(value) => updateRecipient(index, "address", value)}
                      placeholder="0x..."
                    />
                    <Field
                      label="Amount"
                      value={recipient.amount}
                      onChange={(value) => updateRecipient(index, "amount", value)}
                      placeholder="100"
                    />
                    <button
                      type="button"
                      className="self-end rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-mint"
                      onClick={() => removeRecipient(index)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-mint"
                  onClick={addRecipient}
                >
                  Add Recipient
                </button>
              </div>
            ) : null}
          </Panel>

          <Panel title="Review">
            <div className="grid gap-3 md:grid-cols-2">
              <InfoBox label="Name" value={name.trim() || "N/A"} />
              <InfoBox label="Symbol" value={symbol.trim() || "N/A"} />
              <InfoBox label="Total Supply" value={totalSupplyText ? formatSupplyInput(totalSupplyText) : "N/A"} />
              <InfoBox label="Decimals" value="18" note="Fixed by token contract" />
              <InfoBox label="Rewards" value={rewardsEnabled ? "Enabled" : "Disabled"} />
              <InfoBox label="Liquidity" value={liquidityEnabled ? `${UNISWAP_V3_DEX} / ${liquidity.feeTier}` : "Disabled"} />
              <InfoBox label="Quote Token" value={liquidityEnabled ? getQuoteTokenLabel(liquidity.quoteToken) : "N/A"} />
              <InfoBox
                label="Initial Price"
                value={liquidityEnabled && liquidity.initialPrice ? liquidity.initialPrice : "N/A"}
                note={liquidityEnabled ? getPriceDirectionLabel(liquidity.priceDirection) : undefined}
              />
              <InfoBox label="Token Liquidity" value={liquidityEnabled ? liquidity.tokenLiquidity || "N/A" : "N/A"} />
              <InfoBox label="Quote Liquidity" value={liquidityEnabled ? liquidity.quoteLiquidity || "N/A" : "N/A"} />
              <InfoBox label="Airdrop" value={airdropEnabled ? `${recipients.length} recipient(s)` : "Disabled"} />
              <InfoBox label="Status" value={status} />
              <InfoBox label="Creator Allocation" value={allocation.remaining.toString()} />
            </div>

            <div className="mt-4 rounded-md border border-line bg-slate-50 p-4">
              <h3 className="text-sm font-semibold text-ink">Estimated Token Allocation</h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <MiniStat label="Total" value={allocation.total.toString()} />
                <MiniStat label="Rewards" value={allocation.rewards.toString()} />
                <MiniStat label="Liquidity" value={allocation.liquidity.toString()} />
                <MiniStat label="Airdrop" value={allocation.airdrop.toString()} />
                <MiniStat label="Remaining" value={allocation.remaining.toString()} />
              </div>
              {allocation.overAllocated ? (
                <p className="mt-3 text-sm font-semibold text-red-600">Configured allocation exceeds total supply.</p>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                  status === "DRAFT" ? "bg-baseBlue text-white shadow-sm" : "border border-line bg-white text-ink hover:border-mint"
                }`}
                onClick={() => setStatus("DRAFT")}
              >
                Draft
              </button>
              <button
                type="button"
                className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                  status === "READY" ? "bg-baseBlue text-white shadow-sm" : "border border-line bg-white text-ink hover:border-mint"
                }`}
                onClick={() => setStatus("READY")}
              >
                Ready
              </button>
            </div>
          </Panel>

          <Panel title="Save Launch Configuration">
            <p className="text-sm leading-6 text-slate-600">
              Saving stores the launch plan in PostgreSQL for your connected wallet. It does not call TokenFactory and
              will not open a wallet transaction confirmation.
            </p>
          </Panel>

          {formError ? <p className="text-sm font-semibold text-red-600">{formError}</p> : null}
          {savedConfig ? (
            <section className="rounded-lg border border-mint bg-white p-6 shadow-sm">
              <h2 className="text-xl font-semibold text-ink">Configuration Ready</h2>
              <p className="mt-2 text-sm text-slate-600">
                Saved configuration {savedConfig.id}. Manage status and recovery from the launch configuration page.
              </p>
              <Link
                href={`/launch-config/${savedConfig.id}`}
                className="mt-4 inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-baseBlue transition hover:border-mint"
              >
                View Launch Config
              </Link>
            </section>
          ) : null}

        </section>

        <aside className="h-fit rounded-lg border border-line bg-white p-5 shadow-sm lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink">Launch Summary</h2>
            <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-baseBlue">{status}</span>
          </div>
          <div className="mt-4 rounded-lg border border-line bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Token</p>
            <p className="mt-2 break-words text-2xl font-semibold text-ink">{name.trim() || "Untitled Token"}</p>
            <p className="mt-1 text-sm font-semibold text-baseBlue">{symbol.trim() || "SYMBOL"}</p>
          </div>
          <div className="mt-4 grid gap-2 text-sm">
            <SummaryRow label="Supply" value={totalSupplyText ? formatSupplyInput(totalSupplyText) : "N/A"} />
            <SummaryRow label="Wallet" value={address ? shortAddress(address) : "Not connected"} />
            <SummaryRow label="Network" value={isBaseMainnet ? "Base Mainnet" : "Not Base Mainnet"} />
            <SummaryRow label="Chain ID" value={String(chainId || "N/A")} />
            <SummaryRow label="Factory" value={isFactoryConfigured ? shortAddress(factoryAddress) : "Not configured"} />
            <SummaryRow label="Rewards" value={rewardsEnabled ? "Enabled" : "Disabled"} />
            <SummaryRow label="Liquidity" value={liquidityEnabled ? "Configured" : "Disabled"} />
            <SummaryRow label="Airdrop" value={airdropEnabled ? `${recipients.length} recipient(s)` : "Disabled"} />
          </div>
          <div className="mt-4 rounded-md border border-line bg-slate-50 p-4 text-sm text-slate-600">
            Configuration saves to the launch manager first. Any real Base Mainnet transaction still requires your wallet confirmation.
          </div>
          <div className="mt-4 grid gap-3">
            {!isConnected ? (
              <button
                type="button"
                className="w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-60"
                disabled={isConnecting}
                onClick={() => connect({ connector: connectors[0] })}
              >
                {isConnecting ? "Connecting" : "Connect Wallet"}
              </button>
            ) : !isBaseMainnet ? (
              <button
                type="button"
                className="w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-60"
                disabled={isSwitching}
                onClick={() => switchChain({ chainId: base.id })}
              >
                {isSwitching ? "Switching" : "Switch to Base Mainnet"}
              </button>
            ) : (
              <button
                type="button"
                className="w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-60"
                disabled={saving}
                onClick={saveConfiguration}
              >
                {saving ? "Saving Configuration" : "Save Configuration"}
              </button>
            )}
            <Link
              href="/launch-config"
              className="rounded-md border border-line bg-white px-4 py-3 text-center text-sm font-semibold text-ink transition hover:border-mint"
            >
              Manage Launches
            </Link>
          </div>
        </aside>
      </div>
    </main>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-white p-6 shadow-sm backdrop-blur">
      <div className="flex items-center gap-3">
        <span className="h-2 w-2 rounded-full bg-mint" />
        <h2 className="text-xl font-semibold text-ink">{title}</h2>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  inputMode
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: "numeric" | "decimal";
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-ink">{label}</span>
      <input
        className="mt-2 w-full rounded-md border border-line bg-slate-50 px-3 py-3 text-sm outline-none transition placeholder:text-slate-500 focus:border-baseBlue"
        value={value}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-3 rounded-md border border-line bg-slate-50 px-4 py-3 text-sm font-semibold text-ink">
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-line accent-[#23c483]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function InfoBox({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
      {note ? <p className="mt-1 text-xs text-slate-500">{note}</p> : null}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-line bg-slate-50 px-3 py-3">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      <span className="break-all text-right text-sm font-semibold text-ink">{value}</span>
    </div>
  );
}
