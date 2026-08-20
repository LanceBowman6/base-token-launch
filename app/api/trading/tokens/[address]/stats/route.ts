import { NextResponse } from "next/server";
import { assertTokenExists, getPlatformTradingStats, parseTradingStatsRange } from "@/lib/trading/analytics";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  try {
    const { address } = await params;
    const tokenAddress = await assertTokenExists(address);
    const { searchParams } = new URL(request.url);
    const range = parseTradingStatsRange(searchParams.get("range"));
    const stats = await getPlatformTradingStats({
      range,
      tokenAddress
    });

    return NextResponse.json(stats);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token trading stats could not be loaded";
    return NextResponse.json(
      { error: message, code: message === "Token not found" ? "TOKEN_NOT_FOUND" : "INVALID_STATS_QUERY" },
      { status: message === "Token not found" ? 404 : 400 }
    );
  }
}
