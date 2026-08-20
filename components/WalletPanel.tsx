"use client";

import { base } from "wagmi/chains";
import { useAccount, useConnect, useSwitchChain } from "wagmi";
import { shortAddress } from "@/lib/utils";
import { TOKEN_FACTORY_ADDRESS } from "@/lib/contracts";

export function WalletPanel() {
  const { address, isConnected, chain } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const isBaseMainnet = chain?.id === base.id;

  return (
    <aside className="rounded-lg border border-line bg-white p-6 shadow-sm backdrop-blur">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">Wallet</h2>
        <span className="rounded-md border border-line bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-500">Base</span>
      </div>

      {!isConnected ? (
        <div className="mt-5">
          <p className="text-sm text-slate-600">Please connect your wallet.</p>
          <button
            type="button"
            className="mt-5 w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-60"
            disabled={isPending}
            onClick={() => connect({ connector: connectors[0] })}
          >
            {isPending ? "Connecting" : "Connect Wallet"}
          </button>
        </div>
      ) : isBaseMainnet ? (
        <div className="mt-5 space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Status</p>
            <p className="mt-1 text-sm font-medium text-mint">Connected</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Address</p>
            <p className="mt-1 break-all text-sm text-ink">{shortAddress(address)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Network</p>
            <p className="mt-1 text-sm text-ink">Base</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Chain ID</p>
            <p className="mt-1 text-sm text-ink">8453</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Factory</p>
            <p className="mt-1 break-all text-sm text-ink">
              {TOKEN_FACTORY_ADDRESS || "Not configured"}
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          <div>
            <p className="text-sm font-semibold text-red-600">Wrong Network</p>
            <p className="mt-1 text-sm text-slate-600">Please switch to Base Mainnet.</p>
          </div>
          <button
            type="button"
            className="w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-60"
            disabled={isSwitching}
            onClick={() => switchChain({ chainId: base.id })}
          >
            {isSwitching ? "Switching" : "Switch to Base Mainnet"}
          </button>
        </div>
      )}
    </aside>
  );
}
