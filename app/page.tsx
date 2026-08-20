import { WalletPanel } from "@/components/WalletPanel";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl flex-col px-6 py-10">
      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div>
          <div className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 shadow-sm">
            <span className="h-2 w-2 rounded-full bg-mint" />
            Base Mainnet
          </div>
          <h1 className="mt-6 max-w-3xl text-5xl font-semibold leading-tight text-ink md:text-7xl">
            Deploy and manage Base tokens.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">
            A focused launch console for creating tokens, saving launch configurations, discovering pools, and tracking market activity on Base.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="/create"
              className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600"
            >
              Create Token
            </a>
            <a
              href="/tokens"
              className="rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-mint"
            >
              Explore Tokens
            </a>
          </div>
          <div className="mt-10 grid gap-3 sm:grid-cols-3">
            <Stat label="Network" value="Base" />
            <Stat label="Factory" value="Configured" />
            <Stat label="Mode" value="Wallet-confirmed" />
          </div>
        </div>
        <WalletPanel />
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-lg font-semibold text-ink">{value}</p>
    </div>
  );
}
