import { NextResponse } from "next/server";
import { getPlatformTradingStats, parseStatsAddress, parseTradingStatsRange } from "@/lib/trading/analytics";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const chainId = searchParams.get("chainId") || "8453";
    if (chainId !== "8453") {
      return NextResponse.json({ error: "chainId must be 8453", code: "INVALID_CHAIN" }, { status: 400 });
    }

    const range = parseTradingStatsRange(searchParams.get("range"));
    const wallet = searchParams.get("wallet");
    const stats = await getPlatformTradingStats({
      range,
      wallet: wallet ? parseStatsAddress(wallet) : undefined
    });

    return NextResponse.json(stats);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Trading stats could not be loaded", code: "INVALID_STATS_QUERY" },
      { status: 400 }
    );
  }
}
