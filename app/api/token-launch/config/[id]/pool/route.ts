import { NextResponse } from "next/server";
import { getAuthenticatedAddress } from "@/lib/auth";
import {
  PoolLifecycleError,
  buildPoolLifecycleConfig,
  syncExistingPool
} from "@/lib/liquidity/poolLifecycle";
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
    const lifecycleConfig = buildPoolLifecycleConfig(config);
    const pool = await syncExistingPool(lifecycleConfig);
    const updatedConfig = await prisma.tokenLaunchConfig.findUnique({
      where: { id },
      include: { token: true }
    });

    return NextResponse.json({ pool, config: updatedConfig });
  } catch (error) {
    if (error instanceof PoolLifecycleError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Pool status could not be loaded";
    return NextResponse.json({ error: message, code: "POOL_LIFECYCLE_FAILED" }, { status: 400 });
  }
}
