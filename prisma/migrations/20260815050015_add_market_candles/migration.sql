-- CreateTable
CREATE TABLE "MarketCandle" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "tokenAddress" TEXT NOT NULL,
    "poolAddress" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "timestamp" INTEGER NOT NULL,
    "open" DECIMAL(38,18) NOT NULL,
    "high" DECIMAL(38,18) NOT NULL,
    "low" DECIMAL(38,18) NOT NULL,
    "close" DECIMAL(38,18) NOT NULL,
    "volume" DECIMAL(38,18),
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketCandle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketCandle_chainId_tokenAddress_timeframe_timestamp_idx" ON "MarketCandle"("chainId", "tokenAddress", "timeframe", "timestamp");

-- CreateIndex
CREATE INDEX "MarketCandle_chainId_poolAddress_timeframe_timestamp_idx" ON "MarketCandle"("chainId", "poolAddress", "timeframe", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "MarketCandle_tokenAddress_poolAddress_chainId_timeframe_tim_key" ON "MarketCandle"("tokenAddress", "poolAddress", "chainId", "timeframe", "timestamp");
