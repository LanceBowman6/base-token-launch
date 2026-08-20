import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { getAuthenticatedAddress } from "@/lib/auth";
import { validateTokenMetadataInput } from "@/lib/metadataValidation";
import { prisma } from "@/lib/prisma";
import { normalizeAddress } from "@/lib/tokenValidation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  if (!isAddress(address)) {
    return NextResponse.json({ error: "Token address is invalid" }, { status: 400 });
  }

  const token = await prisma.token.findUnique({
    where: {
      address: normalizeAddress(address)
    }
  });

  if (!token) {
    return NextResponse.json({ error: "Token not found" }, { status: 404 });
  }

  return NextResponse.json({ token });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params;

  if (!isAddress(address)) {
    return NextResponse.json({ error: "Token address is invalid" }, { status: 400 });
  }

  const normalizedAddress = normalizeAddress(address);
  const token = await prisma.token.findUnique({
    where: {
      address: normalizedAddress
    }
  });

  if (!token) {
    return NextResponse.json({ error: "Token not found" }, { status: 404 });
  }

  const authenticatedAddress = await getAuthenticatedAddress();
  if (!authenticatedAddress) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  if (!token.creatorAddress || authenticatedAddress !== normalizeAddress(token.creatorAddress)) {
    return NextResponse.json({ error: "You are not authorized to edit this token" }, { status: 403 });
  }

  try {
    const metadata = validateTokenMetadataInput(await request.json());
    const updatedToken = await prisma.token.update({
      where: {
        address: normalizedAddress
      },
      data: metadata
    });

    return NextResponse.json({ token: updatedToken });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Metadata could not be updated";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
