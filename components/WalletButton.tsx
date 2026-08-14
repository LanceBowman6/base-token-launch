"use client";

import { baseSepolia } from "wagmi/chains";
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
        className="rounded-md bg-baseBlue px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
        disabled={isPending}
        onClick={() => connect({ connector: connectors[0] })}
      >
        {isPending ? "Connecting" : "Connect Wallet"}
      </button>
    );
  }

  if (chainId !== baseSepolia.id) {
    return (
      <button
        type="button"
        className="rounded-md border border-baseBlue bg-white px-4 py-2 text-sm font-semibold text-baseBlue transition hover:bg-blue-50 disabled:opacity-60"
        disabled={isSwitching}
        onClick={() => switchChain({ chainId: baseSepolia.id })}
      >
        {isSwitching ? "Switching" : "Switch Network"}
      </button>
    );
  }

  return (
    <button
      type="button"
      className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
      onClick={() => disconnect()}
    >
      {shortAddress(address)}
    </button>
  );
}
