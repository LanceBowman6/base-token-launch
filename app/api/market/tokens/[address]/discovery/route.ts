import { NextResponse } from "next/server";
import { getPoolDiscoveryService } from "@/lib/market-data/poolDiscovery";
import { getMarketDataService } from "@/lib/market-data/service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  try {
    const discovery = await getPoolDiscoveryService().discoverTokenPools(address);
    const service = getMarketDataService();
    await service.syncDiscoveredPools(discovery);
    const marketState = await service.getTokenMarketState(address);

    return NextResponse.json({
      discovery,
      marketState,
      chainId: 8453
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pool discovery failed";
    return NextResponse.json({ error: message, code: "POOL_DISCOVERY_FAILED" }, { status: 400 });
  }
}
