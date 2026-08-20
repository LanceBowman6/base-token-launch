import { NextResponse } from "next/server";
import { checkBaseRpcHealth } from "@/lib/trading/rpc";

export async function GET() {
  const health = await checkBaseRpcHealth();
  return NextResponse.json(health, { status: health.ok ? 200 : 503 });
}
