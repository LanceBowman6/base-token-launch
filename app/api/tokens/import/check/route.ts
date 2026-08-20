import { NextResponse } from "next/server";
import { isAddress, type Address } from "viem";
import { getBaseMainnetClient } from "@/lib/baseMainnetClient";
import { PLATFORM_TOKEN_ABI } from "@/lib/contracts";
import { prisma } from "@/lib/prisma";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress } from "@/lib/tokenValidation";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { address?: unknown } | null;
  const address = typeof body?.address === "string" ? body.address.trim() : "";

  if (!isAddress(address)) {
    return NextResponse.json({ error: "Invalid token address." }, { status: 400 });
  }

  const normalizedAddress = normalizeAddress(address);
  const existingToken = await prisma.token.findUnique({
    where: {
      address: normalizedAddress
    }
  });

  if (existingToken) {
    return NextResponse.json({ error: "Token already exists.", token: existingToken }, { status: 409 });
  }

  try {
    const client = getBaseMainnetClient();
    const [name, symbol, decimals, totalSupply] = await Promise.all([
      client.readContract({
        address: normalizedAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "name"
      }),
      client.readContract({
        address: normalizedAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "symbol"
      }),
      client.readContract({
        address: normalizedAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "decimals"
      }),
      client.readContract({
        address: normalizedAddress as Address,
        abi: PLATFORM_TOKEN_ABI,
        functionName: "totalSupply"
      })
    ]);

    return NextResponse.json({
      token: {
        address: normalizedAddress,
        name,
        symbol,
        decimals,
        totalSupply: totalSupply.toString(),
        chainId: BASE_MAINNET_CHAIN_ID
      }
    });
  } catch {
    return NextResponse.json({ error: "This contract is not a valid ERC-20 token." }, { status: 400 });
  }
}
