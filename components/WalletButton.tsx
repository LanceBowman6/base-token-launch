"use client";

import { base } from "wagmi/chains";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { shortAddress } from "@/lib/utils";

export function WalletButton() {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();

  if (!isConnected) {
    return (
      <button
        type="button"
        className="rounded-md bg-baseBlue px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-60"
        disabled={isPending}
        onClick={() => connect({ connector: connectors[0] })}
      >
        {isPending ? "Connecting" : "Connect Wallet"}
      </button>
    );
  }

  if (chainId !== base.id) {
    return (
      <button
        type="button"
        className="rounded-md border border-baseBlue bg-blue-50 px-4 py-2 text-sm font-semibold text-baseBlue transition hover:border-mint disabled:opacity-60"
        disabled={isSwitching}
        onClick={() => switchChain({ chainId: base.id })}
      >
        {isSwitching ? "Switching" : "Switch to Base Mainnet"}
      </button>
    );
  }

  return (
    <button
      type="button"
      className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-mint"
      onClick={() => disconnect()}
    >
      {shortAddress(address)}
    </button>
  );
}
