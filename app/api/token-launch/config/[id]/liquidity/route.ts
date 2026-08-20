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
    select: {
      id: true,
      creatorAddress: true,
      liquidityEnabled: true,
      liquidityConfig: true,
      totalSupply: true,
      tokenAddress: true,
      status: true
    }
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

  return NextResponse.json({
    liquidityEnabled: config.liquidityEnabled,
    liquidityConfig: config.liquidityConfig,
    status: config.status,
    tokenAddress: config.tokenAddress
  });
}

export async function POST(request: Request, context: RouteContext) {
  const authenticatedAddress = await getAuthenticatedAddress();

  if (!authenticatedAddress) {
    return NextResponse.json({ error: "Wallet authentication is required" }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await prisma.tokenLaunchConfig.findUnique({
    where: { id },
    include: { token: true }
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
    const body = (await request.json()) as {
      liquidityEnabled?: unknown;
      liquidityConfig?: unknown;
    };
    const validationPayload = {
      chainId: existing.chainId,
      name: existing.name,
      symbol: existing.symbol,
      totalSupply: existing.totalSupply,
      decimals: existing.decimals,
      logoUrl: existing.logoUrl,
      description: existing.description,
      websiteUrl: existing.websiteUrl,
      twitterUrl: existing.twitterUrl,
      telegramUrl: existing.telegramUrl,
      discordUrl: existing.discordUrl,
      rewardsEnabled: existing.rewardsEnabled,
      liquidityEnabled: body.liquidityEnabled === true,
      airdropEnabled: existing.airdropEnabled,
      status: existing.status === "DRAFT" ? "DRAFT" : "READY",
      rewardsConfig: existing.rewardsConfig,
      liquidityConfig: body.liquidityEnabled === true ? body.liquidityConfig : null,
      airdropConfig: existing.airdropConfig
    };
    const input = validateTokenLaunchConfigInput(validationPayload);
    const config = await prisma.tokenLaunchConfig.update({
      where: { id },
      data: {
        liquidityEnabled: input.liquidityEnabled,
        liquidityConfig: jsonOrNull(input.liquidityConfig)
      },
      include: { token: true }
    });

    return NextResponse.json({
      config,
      liquidity: {
        enabled: input.liquidityEnabled,
        config: input.liquidityConfig
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Liquidity configuration could not be saved";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
