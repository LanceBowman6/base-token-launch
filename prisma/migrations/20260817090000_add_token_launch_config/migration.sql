CREATE TYPE "TokenLaunchConfigStatus" AS ENUM ('DRAFT', 'READY', 'EXECUTED', 'CANCELLED');

CREATE TABLE "TokenLaunchConfig" (
    "id" TEXT NOT NULL,
    "creatorAddress" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "totalSupply" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "logoUrl" TEXT,
    "description" TEXT,
    "websiteUrl" TEXT,
    "twitterUrl" TEXT,
    "telegramUrl" TEXT,
    "discordUrl" TEXT,
    "rewardsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "liquidityEnabled" BOOLEAN NOT NULL DEFAULT false,
    "airdropEnabled" BOOLEAN NOT NULL DEFAULT false,
    "status" "TokenLaunchConfigStatus" NOT NULL DEFAULT 'DRAFT',
    "rewardsConfig" JSONB,
    "liquidityConfig" JSONB,
    "airdropConfig" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TokenLaunchConfig_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TokenLaunchConfig_creatorAddress_createdAt_idx" ON "TokenLaunchConfig"("creatorAddress", "createdAt");
CREATE INDEX "TokenLaunchConfig_chainId_createdAt_idx" ON "TokenLaunchConfig"("chainId", "createdAt");
CREATE INDEX "TokenLaunchConfig_status_createdAt_idx" ON "TokenLaunchConfig"("status", "createdAt");
