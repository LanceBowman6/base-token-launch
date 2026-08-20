import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { getOhlcvService } from "@/lib/market-data/ohlcv";
import { parseOhlcvQuery } from "@/lib/market-data/query";
import { MarketDataError } from "@/lib/market-data/types";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  if (!isAddress(address)) {
    return NextResponse.json({ error: "Token address is invalid", code: "INVALID_ADDRESS" }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const query = parseOhlcvQuery(searchParams);
    const data = await getOhlcvService().getTokenOhlcv({
      address,
      timeframe: query.timeframe,
      range: query.range,
      limit: query.limit
    });

    return NextResponse.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "OHLCV data could not be loaded";
    const status = error instanceof MarketDataError ? error.status : 400;
    const code = error instanceof MarketDataError ? error.code : "INVALID_OHLCV_QUERY";
    return NextResponse.json({ error: message, code }, { status });
  }
}
