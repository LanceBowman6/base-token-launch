-- CreateTable
CREATE TABLE "MarketToken" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "decimals" INTEGER,
    "logoUrl" TEXT,
    "priceUsd" DECIMAL(38,18),
    "priceChange24h" DECIMAL(38,18),
    "volume24hUsd" DECIMAL(38,18),
    "liquidityUsd" DECIMAL(38,18),
    "marketCapUsd" DECIMAL(38,18),
    "fdvUsd" DECIMAL(38,18),
    "source" TEXT NOT NULL,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pool" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "dex" TEXT NOT NULL,
    "version" TEXT,
    "token0Address" TEXT NOT NULL,
    "token1Address" TEXT NOT NULL,
    "token0Symbol" TEXT,
    "token1Symbol" TEXT,
    "feeTier" INTEGER,
    "priceUsd" DECIMAL(38,18),
    "liquidityUsd" DECIMAL(38,18),
    "volume24hUsd" DECIMAL(38,18),
    "source" TEXT NOT NULL,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketSnapshot" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "tokenAddress" TEXT NOT NULL,
    "priceUsd" DECIMAL(38,18),
    "volume24hUsd" DECIMAL(38,18),
    "liquidityUsd" DECIMAL(38,18),
    "source" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketToken_chainId_symbol_idx" ON "MarketToken"("chainId", "symbol");

-- CreateIndex
CREATE INDEX "MarketToken_chainId_lastSyncedAt_idx" ON "MarketToken"("chainId", "lastSyncedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketToken_chainId_address_key" ON "MarketToken"("chainId", "address");

-- CreateIndex
CREATE INDEX "Pool_chainId_dex_idx" ON "Pool"("chainId", "dex");

-- CreateIndex
CREATE INDEX "Pool_chainId_token0Address_idx" ON "Pool"("chainId", "token0Address");

-- CreateIndex
CREATE INDEX "Pool_chainId_token1Address_idx" ON "Pool"("chainId", "token1Address");

-- CreateIndex
CREATE INDEX "Pool_chainId_lastSyncedAt_idx" ON "Pool"("chainId", "lastSyncedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Pool_chainId_address_key" ON "Pool"("chainId", "address");

-- CreateIndex
CREATE INDEX "MarketSnapshot_chainId_tokenAddress_capturedAt_idx" ON "MarketSnapshot"("chainId", "tokenAddress", "capturedAt");

-- AddForeignKey
ALTER TABLE "Pool" ADD CONSTRAINT "Pool_chainId_token0Address_fkey" FOREIGN KEY ("chainId", "token0Address") REFERENCES "MarketToken"("chainId", "address") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pool" ADD CONSTRAINT "Pool_chainId_token1Address_fkey" FOREIGN KEY ("chainId", "token1Address") REFERENCES "MarketToken"("chainId", "address") ON DELETE RESTRICT ON UPDATE CASCADE;
