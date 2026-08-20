import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getAuthenticatedAddress } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseLaunchConfigListQuery } from "@/lib/tokenLaunchQuery";
import { validateTokenLaunchConfigInput } from "@/lib/tokenLaunchConfigValidation";

function jsonOrNull(value: unknown) {
  return value ? (value as Prisma.InputJsonValue) : Prisma.JsonNull;
}

export async function GET(request: Request) {
  try {
    const authenticatedAddress = await getAuthenticatedAddress();

    if (!authenticatedAddress) {
      return NextResponse.json({ error: "Wallet authentication is required" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const query = parseLaunchConfigListQuery(searchParams);
    const where: Prisma.TokenLaunchConfigWhereInput = {
      creatorAddress: authenticatedAddress,
      ...(query.status !== "ALL" ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: "insensitive" } },
              { symbol: { contains: query.search, mode: "insensitive" } },
              { tokenAddress: { startsWith: query.search.toLowerCase() } },
              { transactionHash: { startsWith: query.search.toLowerCase() } }
            ]
          }
        : {})
    };
    const statsWhere: Prisma.TokenLaunchConfigWhereInput = {
      creatorAddress: authenticatedAddress
    };
    const [configs, total, statsRows] = await Promise.all([
      prisma.tokenLaunchConfig.findMany({
        where,
        include: { token: true },
        orderBy: { createdAt: "desc" },
        skip: query.skip,
        take: query.limit
      }),
      prisma.tokenLaunchConfig.count({ where }),
      prisma.tokenLaunchConfig.groupBy({
        by: ["status"],
        where: statsWhere,
        _count: { status: true }
      })
    ]);

    const stats = {
      total: statsRows.reduce((sum, row) => sum + row._count.status, 0),
      draft: countStatus(statsRows, "DRAFT"),
      ready: countStatus(statsRows, "READY"),
      creating: countStatus(statsRows, "CREATING"),
      executed: countStatus(statsRows, "EXECUTED"),
      failed: countStatus(statsRows, "FAILED")
    };

    return NextResponse.json({
      configs,
      total,
      totalPages: Math.max(Math.ceil(total / query.limit), 1),
      page: query.page,
      limit: query.limit,
      stats
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Launch configurations could not be loaded";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const authenticatedAddress = await getAuthenticatedAddress();

    if (!authenticatedAddress) {
      return NextResponse.json({ error: "Wallet authentication is required" }, { status: 401 });
    }

    const input = validateTokenLaunchConfigInput(await request.json());
    const config = await prisma.tokenLaunchConfig.create({
      data: {
        ...input,
        creatorAddress: authenticatedAddress,
        rewardsConfig: jsonOrNull(input.rewardsConfig),
        liquidityConfig: jsonOrNull(input.liquidityConfig),
        airdropConfig: jsonOrNull(input.airdropConfig)
      }
    });

    return NextResponse.json({ config }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token launch configuration could not be saved";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function countStatus(
  rows: Array<{ status: string; _count: { status: number } }>,
  status: string
) {
  return rows.find((row) => row.status === status)?._count.status || 0;
}
