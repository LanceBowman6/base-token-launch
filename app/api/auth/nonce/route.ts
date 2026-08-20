import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { createNonce } from "@/lib/auth";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { address?: string } | null;
  const address = body?.address;

  if (!address || !isAddress(address)) {
    return NextResponse.json({ error: "address must be a valid Ethereum address" }, { status: 400 });
  }

  return NextResponse.json(createNonce(address));
}
