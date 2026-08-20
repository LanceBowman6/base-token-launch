import { NextResponse } from "next/server";
import { getMarketDataService } from "@/lib/market-data/service";
import { MarketDataError } from "@/lib/market-data/types";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  try {
    const pool = await getMarketDataService().getPool(address);

    if (!pool) {
      return NextResponse.json({ error: "Market pool not found" }, { status: 404 });
    }

    return NextResponse.json({ pool, chainId: 8453 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Market pool could not be loaded";
    const status = error instanceof MarketDataError ? error.status : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
