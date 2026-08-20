CREATE TABLE "LiquidityPosition" (
    "id" TEXT NOT NULL,
    "launchConfigId" TEXT NOT NULL,
    "poolAddress" TEXT NOT NULL,
    "positionTokenId" TEXT NOT NULL,
    "positionOwner" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "token0Address" TEXT NOT NULL,
    "token1Address" TEXT NOT NULL,
    "feeTier" INTEGER NOT NULL,
    "tickLower" INTEGER NOT NULL,
    "tickUpper" INTEGER NOT NULL,
    "liquidity" TEXT NOT NULL,
    "amount0" TEXT NOT NULL,
    "amount1" TEXT NOT NULL,
    "transactionHash" TEXT NOT NULL,
    "blockNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiquidityPosition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiquidityPosition_transactionHash_key" ON "LiquidityPosition"("transactionHash");
CREATE UNIQUE INDEX "LiquidityPosition_chainId_positionTokenId_key" ON "LiquidityPosition"("chainId", "positionTokenId");
CREATE INDEX "LiquidityPosition_launchConfigId_createdAt_idx" ON "LiquidityPosition"("launchConfigId", "createdAt");
CREATE INDEX "LiquidityPosition_poolAddress_idx" ON "LiquidityPosition"("poolAddress");
CREATE INDEX "LiquidityPosition_positionOwner_createdAt_idx" ON "LiquidityPosition"("positionOwner", "createdAt");
