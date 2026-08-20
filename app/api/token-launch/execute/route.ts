import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { isHash } from "viem";
import { getAuthenticatedAddress } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TokenLaunchExecutionError, verifyTokenLaunchTransaction } from "@/lib/tokenLaunchExecution";
import { getLaunchStatusAfterExecutionError } from "@/lib/tokenLaunchStatus";
import { normalizeAddress } from "@/lib/tokenValidation";

export async function POST(request: Request) {
  try {
    const authenticatedAddress = await getAuthenticatedAddress();

    if (!authenticatedAddress) {
      return NextResponse.json({ error: "Wallet authentication is required", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as {
      launchConfigId?: string;
      transactionHash?: string;
    } | null;

    if (!body?.launchConfigId) {
      return NextResponse.json({ error: "launchConfigId is required", code: "INVALID_LAUNCH_CONFIG" }, { status: 400 });
    }

    if (!body.transactionHash || !isHash(body.transactionHash)) {
      return NextResponse.json({ error: "transactionHash must be valid", code: "INVALID_LAUNCH_CONFIG" }, { status: 400 });
    }

    const config = await prisma.tokenLaunchConfig.findUnique({
      where: { id: body.launchConfigId },
      include: { token: true }
    });

    if (!config) {
      return NextResponse.json({ error: "Launch configuration was not found", code: "INVALID_LAUNCH_CONFIG" }, { status: 404 });
    }

    if (normalizeAddress(config.creatorAddress) !== authenticatedAddress) {
      return NextResponse.json({ error: "You are not authorized to execute this configuration", code: "UNAUTHORIZED" }, { status: 403 });
    }

    const normalizedHash = body.transactionHash.toLowerCase();
    const existingToken = await prisma.token.findUnique({
      where: { transactionHash: normalizedHash }
    });

    if (existingToken) {
      const linkedConfig =
        config.tokenId === existingToken.id
          ? config
          : await prisma.tokenLaunchConfig.update({
              where: { id: config.id },
              data: {
                status: "EXECUTED",
                tokenId: existingToken.id,
                tokenAddress: existingToken.address,
                transactionHash: existingToken.transactionHash,
                executedAt: config.executedAt || new Date()
              }
            });

      return NextResponse.json({
        token: existingToken,
        config: linkedConfig,
        code: "DUPLICATE_TRANSACTION"
      });
    }

    await prisma.tokenLaunchConfig.update({
      where: { id: config.id },
      data: {
        status: "CREATING",
        transactionHash: normalizedHash
      }
    });

    let verified: Awaited<ReturnType<typeof verifyTokenLaunchTransaction>>;
    try {
      verified = await verifyTokenLaunchTransaction({
        transactionHash: body.transactionHash,
        creatorAddress: authenticatedAddress,
        name: config.name,
        symbol: config.symbol,
        totalSupply: config.totalSupply
      });
    } catch (error) {
      if (error instanceof TokenLaunchExecutionError) {
        const nextStatus = getLaunchStatusAfterExecutionError(error.code);

        if (nextStatus === "FAILED") {
          await prisma.tokenLaunchConfig.update({
            where: { id: config.id },
            data: {
              status: nextStatus,
              transactionHash: normalizedHash
            }
          });
        }
      }

      throw error;
    }

    const result = await prisma.$transaction(async (tx) => {
      const token = await tx.token.upsert({
        where: { address: verified.address },
        create: {
          address: verified.address,
          name: verified.name,
          symbol: verified.symbol,
          totalSupply: verified.totalSupply,
          decimals: verified.decimals,
          creatorAddress: verified.creatorAddress,
          factoryAddress: verified.factoryAddress,
          transactionHash: verified.transactionHash,
          blockNumber: verified.blockNumber,
          chainId: verified.chainId,
          source: "PLATFORM_CREATED",
          logoUrl: config.logoUrl,
          description: config.description,
          websiteUrl: config.websiteUrl,
          twitterUrl: config.twitterUrl,
          telegramUrl: config.telegramUrl,
          discordUrl: config.discordUrl
        },
        update: {}
      });

      const updatedConfig = await tx.tokenLaunchConfig.update({
        where: { id: config.id },
        data: {
          status: "EXECUTED",
          tokenId: token.id,
          tokenAddress: token.address,
          transactionHash: token.transactionHash,
          executedAt: new Date()
        }
      });

      return { token, config: updatedConfig };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof TokenLaunchExecutionError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Token or transaction already exists", code: "DUPLICATE_TRANSACTION" }, { status: 409 });
    }

    const message = error instanceof Error ? error.message : "Token launch execution failed";
    return NextResponse.json({ error: message, code: "UNKNOWN_ERROR" }, { status: 400 });
  }
}
