import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { clearAuthSession, setAuthSession, verifyNonceSignature } from "@/lib/auth";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    address?: string;
    nonce?: string;
    signature?: `0x${string}`;
  } | null;

  if (!body?.address || !isAddress(body.address) || !body.nonce || !body.signature) {
    return NextResponse.json({ error: "address, nonce, and signature are required" }, { status: 400 });
  }

  const valid = await verifyNonceSignature({
    address: body.address,
    nonce: body.nonce,
    signature: body.signature
  });

  if (!valid) {
    return NextResponse.json({ error: "Signature verification failed" }, { status: 401 });
  }

  await setAuthSession(body.address);
  return NextResponse.json({ authenticated: true });
}

export async function DELETE() {
  await clearAuthSession();
  return NextResponse.json({ authenticated: false });
}
