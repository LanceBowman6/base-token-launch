import { NextResponse } from "next/server";
import { isHash } from "viem";
import { getAuthenticatedAddress } from "@/lib/auth";
import {
  LiquidityPositionError,
  getLiquidityPositionLifecycleStatus,
  prepareLiquidityMint,
  verifyLiquidityMintTransaction
} from "@/lib/liquidity/liquidityPosition";
import { prisma } from "@/lib/prisma";
import { assertConfigOwner } from "@/lib/tokenLaunchConfigValidation";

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
    const config = await prisma.tokenLaunchConfig.findUnique({
      where: { id }
    });

    if (!config) {
      return NextResponse.json({ error: "Token launch configuration was not found", code: "INVALID_LAUNCH_CONFIG" }, { status: 404 });
    }

    assertConfigOwner(config.creatorAddress, authenticatedAddress);
    const positions = await prisma.liquidityPosition.findMany({
      where: { launchConfigId: id },
      orderBy: { createdAt: "desc" },
      take: 5
    });
    const preparation = await prepareLiquidityMint(config, authenticatedAddress);

    return NextResponse.json({
      preparation,
      liquidityStatus: getLiquidityPositionLifecycleStatus({
        preparation,
        hasActivePosition: positions.length > 0
      }),
      positions
    });
  } catch (error) {
    if (error instanceof LiquidityPositionError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          liquidityStatus: getLiquidityPositionLifecycleStatus({
            preparation: null,
            errorCode: error.code
          })
        },
        { status: error.status }
      );
    }

    const message = error instanceof Error ? error.message : "Liquidity preparation failed";
    return NextResponse.json({ error: message, code: "LIQUIDITY_POSITION_FAILED" }, { status: 400 });
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const authenticatedAddress = await getAuthenticatedAddress();

    if (!authenticatedAddress) {
      return NextResponse.json({ error: "Wallet authentication is required", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as { transactionHash?: string } | null;
    if (!body?.transactionHash || !isHash(body.transactionHash)) {
      return NextResponse.json({ error: "transactionHash must be valid", code: "INVALID_TRANSACTION_HASH" }, { status: 400 });
    }

    const { id } = await context.params;
    const config = await prisma.tokenLaunchConfig.findUnique({
      where: { id }
    });

    if (!config) {
      return NextResponse.json({ error: "Token launch configuration was not found", code: "INVALID_LAUNCH_CONFIG" }, { status: 404 });
    }

    assertConfigOwner(config.creatorAddress, authenticatedAddress);
    const position = await verifyLiquidityMintTransaction({
      transactionHash: body.transactionHash,
      walletAddress: authenticatedAddress,
      launchConfig: config
    });

    return NextResponse.json({ position }, { status: 201 });
  } catch (error) {
    if (error instanceof LiquidityPositionError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Liquidity verification failed";
    return NextResponse.json({ error: message, code: "LIQUIDITY_POSITION_FAILED" }, { status: 400 });
  }
}
