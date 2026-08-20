CREATE TYPE "TradeSide" AS ENUM ('BUY', 'SELL');

CREATE TYPE "TradeStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

CREATE TABLE "Trade" (
    "id" TEXT NOT NULL,
    "transactionHash" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "tokenAddress" TEXT NOT NULL,
    "tokenSymbol" TEXT NOT NULL,
    "side" "TradeSide" NOT NULL,
    "amountIn" TEXT NOT NULL,
    "amountOut" TEXT,
    "inputTokenAddress" TEXT NOT NULL,
    "outputTokenAddress" TEXT NOT NULL,
    "inputTokenSymbol" TEXT NOT NULL,
    "outputTokenSymbol" TEXT NOT NULL,
    "route" JSONB,
    "status" "TradeStatus" NOT NULL,
    "blockNumber" TEXT,
    "timestamp" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Trade_transactionHash_key" ON "Trade"("transactionHash");
CREATE INDEX "Trade_walletAddress_createdAt_idx" ON "Trade"("walletAddress", "createdAt");
CREATE INDEX "Trade_tokenAddress_createdAt_idx" ON "Trade"("tokenAddress", "createdAt");
CREATE INDEX "Trade_chainId_createdAt_idx" ON "Trade"("chainId", "createdAt");
