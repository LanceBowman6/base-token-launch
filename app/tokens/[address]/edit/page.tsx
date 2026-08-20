import Link from "next/link";
import { EditTokenMetadataClient } from "./EditTokenMetadataClient";

export default async function EditTokenMetadataPage({
  params
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Link
        href={`/tokens/${address}`}
        className="inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
      >
        Back to Token
      </Link>
      <p className="mt-8 text-sm font-semibold uppercase tracking-wide text-baseBlue">Base Mainnet</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink">Edit Token Metadata</h1>
      <EditTokenMetadataClient tokenAddress={address} />
    </main>
  );
}
