import Link from "next/link";
import { TokenDetailClient } from "./TokenDetailClient";

export default async function TokenDetailPage({
  params
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <Link
        href="/tokens"
        className="inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
      >
        Back to Tokens
      </Link>
      <TokenDetailClient tokenAddress={address} />
    </main>
  );
}
