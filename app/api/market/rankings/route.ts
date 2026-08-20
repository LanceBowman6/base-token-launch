import { NextResponse } from "next/server";
import { parseMarketRankingQuery } from "@/lib/market-data/query";
import { getMarketDataService } from "@/lib/market-data/service";
import { MarketDataError } from "@/lib/market-data/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  try {
    const query = parseMarketRankingQuery(searchParams);
    const service = getMarketDataService();
    const { data, total } = await service.listRankedTokens({
      type: query.type,
      skip: query.skip,
      take: query.limit
    });

    return NextResponse.json({
      data,
      total,
      totalPages: Math.max(Math.ceil(total / query.limit), 1),
      page: query.page,
      limit: query.limit,
      type: query.type
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Market rankings could not be loaded";
    const status = error instanceof MarketDataError ? error.status : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
