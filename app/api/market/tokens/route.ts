import { NextResponse } from "next/server";
import { parseMarketListQuery } from "@/lib/market-data/query";
import { getMarketDataService } from "@/lib/market-data/service";
import { MarketDataError } from "@/lib/market-data/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  try {
    const query = parseMarketListQuery(searchParams);
    const service = getMarketDataService();
    const { tokens, total, discoveryStatus } = await service.listExploreTokens({
      skip: query.skip,
      take: query.limit,
      search: query.search,
      source: query.source,
      sort: query.sort
    });

    return NextResponse.json({
      tokens,
      total,
      totalPages: Math.max(Math.ceil(total / query.limit), 1),
      page: query.page,
      limit: query.limit,
      discoveryStatus,
      chainId: 8453
    }, {
      headers: {
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Market tokens could not be loaded";
    const status = error instanceof MarketDataError ? error.status : 400;
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
