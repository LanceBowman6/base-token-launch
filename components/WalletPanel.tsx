"use client";

import { baseSepolia } from "wagmi/chains";
import { useAccount, useConnect, useSwitchChain } from "wagmi";
import { shortAddress } from "@/lib/utils";

export function WalletPanel() {
  const { address, isConnected, chain } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const isBaseSepolia = chain?.id === baseSepolia.id;

  return (
    <aside className="rounded-lg border border-line bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-ink">Wallet</h2>

      {!isConnected ? (
        <div className="mt-5">
          <p className="text-sm text-slate-600">Please connect your wallet.</p>
          <button
            type="button"
            className="mt-5 w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            disabled={isPending}
            onClick={() => connect({ connector: connectors[0] })}
          >
            {isPending ? "Connecting" : "Connect Wallet"}
          </button>
        </div>
      ) : isBaseSepolia ? (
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
            <p className="mt-1 text-sm text-ink">Base Sepolia</p>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          <div>
            <p className="text-sm font-semibold text-red-600">Wrong Network</p>
            <p className="mt-1 text-sm text-slate-600">Please switch to Base Sepolia.</p>
          </div>
          <button
            type="button"
            className="w-full rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            disabled={isSwitching}
            onClick={() => switchChain({ chainId: baseSepolia.id })}
          >
            {isSwitching ? "Switching" : "Switch Network"}
          </button>
        </div>
      )}
    </aside>
  );
}
