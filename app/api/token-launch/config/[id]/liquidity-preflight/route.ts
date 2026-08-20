import { NextResponse } from "next/server";
import { getAuthenticatedAddress } from "@/lib/auth";
import {
  LiquidityPreflightError,
  readLiquidityPreflightDatabaseCounts,
  runLiquidityPreflight
} from "@/lib/liquidity/liquidityPreflight";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const authenticatedAddress = await getAuthenticatedAddress();

    if (!authenticatedAddress) {
      return NextResponse.json({ error: "Wallet authentication is required", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const { id } = await context.params;
    const [preflight, database] = await Promise.all([
      runLiquidityPreflight(id, authenticatedAddress),
      readLiquidityPreflightDatabaseCounts()
    ]);

    return NextResponse.json({ preflight, database });
  } catch (error) {
    if (error instanceof LiquidityPreflightError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Liquidity preflight failed";
    return NextResponse.json({ error: message, code: "LIQUIDITY_PREFLIGHT_FAILED" }, { status: 400 });
  }
}
