import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getAuthenticatedAddress } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TradeVerificationError, verifyTradeTransaction } from "@/lib/tradeChainVerification";
import { parseTradeListQuery, validateTradeCreateInput } from "@/lib/tradeValidation";
import { normalizeAddress } from "@/lib/tokenValidation";
import { calculateTradingStats } from "@/lib/trading/analytics";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = parseTradeListQuery(searchParams);
    const authenticatedAddress = await getAuthenticatedAddress();

    if (query.wallet && authenticatedAddress && query.wallet !== authenticatedAddress) {
      return NextResponse.json({ error: "You are not authorized to view this wallet history" }, { status: 403 });
    }

    const where: Prisma.TradeWhereInput = {
      chainId: 8453,
      ...(query.wallet ? { walletAddress: query.wallet } : {}),
      ...(query.token ? { tokenAddress: query.token } : {}),
      ...(query.side ? { side: query.side } : {}),
      ...(query.from || query.to
        ? {
            timestamp: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {})
            }
          }
        : {})
    };
    const statsWhere: Prisma.TradeWhereInput = {
      ...where,
      status: "SUCCESS"
    };

    const [trades, total, statsTrades] = await Promise.all([
      prisma.trade.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: query.skip,
        take: query.limit
      }),
      prisma.trade.count({ where }),
      prisma.trade.findMany({ where: statsWhere })
    ]);

    return NextResponse.json({
      trades,
      total,
      totalPages: Math.max(Math.ceil(total / query.limit), 1),
      page: query.page,
      limit: query.limit,
      stats: calculateTradingStats(statsTrades)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid trade query";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const input = validateTradeCreateInput(await request.json());
    const authenticatedAddress = await getAuthenticatedAddress();

    if (authenticatedAddress && authenticatedAddress !== normalizeAddress(input.walletAddress)) {
      return NextResponse.json({ error: "You are not authorized to save this trade" }, { status: 403 });
    }

    const existingTrade = await prisma.trade.findUnique({
      where: {
        transactionHash: input.transactionHash
      }
    });
    if (existingTrade) {
      return NextResponse.json({ trade: existingTrade, code: "TRADE_ALREADY_RECORDED" });
    }

    const verified = await verifyTradeTransaction(input);
    const trade = await prisma.trade.create({
      data: {
        ...verified
      }
    });

    return NextResponse.json({ trade }, { status: 201 });
  } catch (error) {
    if (error instanceof TradeVerificationError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Trade already exists" }, { status: 409 });
    }

    const message = error instanceof Error ? error.message : "Trade could not be saved";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
