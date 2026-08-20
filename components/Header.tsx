"use client";

import Link from "next/link";
import { WalletButton } from "@/components/WalletButton";

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-night/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-6 py-3 sm:min-h-[64px] sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <Link href="/" className="flex items-center gap-3 text-base font-semibold text-ink">
          <span className="flex h-8 w-8 items-center justify-center rounded-md border border-line bg-baseBlue text-xs font-black text-white shadow-sm">
            B
          </span>
          <span className="tracking-wide">Base Launch Terminal</span>
          <span className="hidden rounded-md border border-line bg-slate-50 px-2 py-1 text-[11px] font-semibold uppercase text-slate-500 md:inline-flex">
            Mainnet
          </span>
        </Link>
        <nav className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <Link href="/dashboard" className="rounded-md px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-ink">
            Dashboard
          </Link>
          <Link href="/dashboard/trades" className="rounded-md px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-ink">
            Trades
          </Link>
          <Link href="/tokens" className="rounded-md px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-ink">
            Explore
          </Link>
          <Link href="/import" className="rounded-md px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-ink">
            Import
          </Link>
          <Link href="/create" className="rounded-md px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-ink">
            Create Token
          </Link>
          <WalletButton />
        </nav>
      </div>
    </header>
  );
}
