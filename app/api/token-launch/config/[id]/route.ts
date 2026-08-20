import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getAuthenticatedAddress } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  assertConfigOwner,
  validateTokenLaunchConfigInput
} from "@/lib/tokenLaunchConfigValidation";

function jsonOrNull(value: unknown) {
  return value ? (value as Prisma.InputJsonValue) : Prisma.JsonNull;
}

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const authenticatedAddress = await getAuthenticatedAddress();

  if (!authenticatedAddress) {
    return NextResponse.json({ error: "Wallet authentication is required" }, { status: 401 });
  }

  const { id } = await context.params;
  const config = await prisma.tokenLaunchConfig.findUnique({
    where: { id },
    include: { token: true }
  });

  if (!config) {
    return NextResponse.json({ error: "Token launch configuration was not found" }, { status: 404 });
  }

  try {
    assertConfigOwner(config.creatorAddress, authenticatedAddress);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Not authorized";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  return NextResponse.json({ config });
}

export async function PATCH(request: Request, context: RouteContext) {
  const authenticatedAddress = await getAuthenticatedAddress();

  if (!authenticatedAddress) {
    return NextResponse.json({ error: "Wallet authentication is required" }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await prisma.tokenLaunchConfig.findUnique({
    where: { id }
  });

  if (!existing) {
    return NextResponse.json({ error: "Token launch configuration was not found" }, { status: 404 });
  }

  try {
    assertConfigOwner(existing.creatorAddress, authenticatedAddress);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Not authorized";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  try {
    const input = validateTokenLaunchConfigInput(await request.json());
    const config = await prisma.tokenLaunchConfig.update({
      where: { id },
      data: {
        ...input,
        creatorAddress: authenticatedAddress,
        rewardsConfig: jsonOrNull(input.rewardsConfig),
        liquidityConfig: jsonOrNull(input.liquidityConfig),
        airdropConfig: jsonOrNull(input.airdropConfig)
      }
    });

    return NextResponse.json({ config });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token launch configuration could not be updated";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
