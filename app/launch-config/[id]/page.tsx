import { LaunchConfigClient } from "./LaunchConfigClient";

export default async function LaunchConfigPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tx?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);

  return <LaunchConfigClient id={id} initialTransactionHash={query.tx || ""} />;
}
