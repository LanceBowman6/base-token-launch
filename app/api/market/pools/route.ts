import { NextResponse } from "next/server";
import { parseMarketListQuery } from "@/lib/market-data/query";
import { getMarketDataService } from "@/lib/market-data/service";
import { MarketDataError } from "@/lib/market-data/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  try {
    const query = parseMarketListQuery(searchParams);
    const service = getMarketDataService();
    const [pools, total] = await Promise.all([
      service.listPools({ skip: query.skip, take: query.limit }),
      service.countPools()
    ]);

    return NextResponse.json({
      pools,
      total,
      totalPages: Math.max(Math.ceil(total / query.limit), 1),
      page: query.page,
      limit: query.limit,
      chainId: 8453
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Market pools could not be loaded";
    const status = error instanceof MarketDataError ? error.status : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
