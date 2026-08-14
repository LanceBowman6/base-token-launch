"use client";

import Link from "next/link";
import { WalletButton } from "@/components/WalletButton";

export function Header() {
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between px-6">
        <Link href="/" className="text-lg font-semibold text-ink">
          Base Token Launch
        </Link>
        <nav className="flex items-center gap-5">
          <Link href="/tokens" className="text-sm font-medium text-slate-600 hover:text-ink">
            Tokens
          </Link>
          <Link href="/create" className="text-sm font-medium text-slate-600 hover:text-ink">
            Create Token
          </Link>
          <WalletButton />
        </nav>
      </div>
    </header>
  );
}
