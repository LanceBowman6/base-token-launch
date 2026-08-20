import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { prisma } from "@/lib/prisma";
import { parseTokenListQuery } from "@/lib/tokenExplore";
import { validateTokenCreateInput } from "@/lib/tokenValidation";
import { verifyTokenCreatedOnChain } from "@/lib/tokenChainVerification";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const creator = (searchParams.get("creator") || "").trim();

  let query;

  try {
    query = parseTokenListQuery(searchParams);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid token query";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  if (creator && !isAddress(creator)) {
    return NextResponse.json({ error: "creator must be a valid Ethereum address" }, { status: 400 });
  }

  const where: Prisma.TokenWhereInput = {
    chainId: 8453,
    ...(creator ? { creatorAddress: creator.toLowerCase(), source: "PLATFORM_CREATED" } : {}),
    ...(!creator && query.source !== "ALL" ? { source: query.source } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: "insensitive" } },
            { symbol: { contains: query.search, mode: "insensitive" } },
            { address: { startsWith: query.search.toLowerCase() } }
          ]
        }
      : {})
  };

  const [tokens, total] = await Promise.all([
    prisma.token.findMany({
      where,
      orderBy: query.orderBy,
      skip: query.skip,
      take: query.limit
    }),
    prisma.token.count({ where })
  ]);

  return NextResponse.json({
    tokens,
    total,
    totalPages: Math.max(Math.ceil(total / query.limit), 1),
    page: query.page,
    limit: query.limit
  });
}

export async function POST(request: Request) {
  try {
    const input = validateTokenCreateInput(await request.json());
    await verifyTokenCreatedOnChain(input);

    const token = await prisma.token.create({
      data: {
        ...input,
        source: "PLATFORM_CREATED"
      }
    });

    return NextResponse.json({ token }, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2003")
    ) {
      return NextResponse.json({ error: "Token already exists" }, { status: 409 });
    }

    const message = error instanceof Error ? error.message : "Token could not be saved";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
