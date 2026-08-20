import { NextResponse } from "next/server";
import { getAuthenticatedAddress } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeTradeHash } from "@/lib/tradeValidation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ transactionHash: string }> }
) {
  try {
    const { transactionHash } = await params;
    const normalizedHash = normalizeTradeHash(transactionHash);
    const trade = await prisma.trade.findUnique({
      where: {
        transactionHash: normalizedHash
      }
    });

    if (!trade) {
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    const authenticatedAddress = await getAuthenticatedAddress();
    if (authenticatedAddress && authenticatedAddress !== trade.walletAddress) {
      return NextResponse.json({ error: "You are not authorized to view this trade" }, { status: 403 });
    }

    return NextResponse.json({ trade });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Trade lookup failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
