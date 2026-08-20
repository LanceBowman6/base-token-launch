import { NextResponse } from "next/server";
import { isHash } from "viem";
import { getAuthenticatedAddress } from "@/lib/auth";
import {
  PoolLifecycleError,
  buildPoolLifecycleConfig,
  verifyInitializePoolTransaction
} from "@/lib/liquidity/poolLifecycle";
import { prisma } from "@/lib/prisma";
import { assertConfigOwner } from "@/lib/tokenLaunchConfigValidation";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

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
    const lifecycleConfig = buildPoolLifecycleConfig(config);
    const pool = await verifyInitializePoolTransaction({
      transactionHash: body.transactionHash,
      walletAddress: authenticatedAddress,
      config: lifecycleConfig
    });
    const updatedConfig = await prisma.tokenLaunchConfig.findUnique({
      where: { id },
      include: { token: true }
    });

    return NextResponse.json({ pool, config: updatedConfig }, { status: 201 });
  } catch (error) {
    if (error instanceof PoolLifecycleError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Pool initialization verification failed";
    return NextResponse.json({ error: message, code: "POOL_INITIALIZATION_FAILED" }, { status: 400 });
  }
}
