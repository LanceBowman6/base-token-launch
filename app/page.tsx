import { WalletPanel } from "@/components/WalletPanel";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl flex-col px-6 py-14">
      <section className="grid gap-10 lg:grid-cols-[1fr_380px] lg:items-center">
        <div>
          <p className="mb-4 text-sm font-semibold uppercase tracking-wide text-baseBlue">
            Base Sepolia MVP
          </p>
          <h1 className="max-w-3xl text-5xl font-semibold leading-tight text-ink md:text-6xl">
            Base Token Launch
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">
            Create and discover tokens on Base.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="/create"
              className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Create Token
            </a>
            <a
              href="/tokens"
              className="rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
            >
              Explore Tokens
            </a>
          </div>
        </div>
        <WalletPanel />
      </section>
    </main>
  );
}
