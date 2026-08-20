ALTER TABLE "TokenLaunchConfig"
ADD COLUMN "tokenId" TEXT,
ADD COLUMN "tokenAddress" TEXT,
ADD COLUMN "transactionHash" TEXT,
ADD COLUMN "executedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "TokenLaunchConfig_tokenId_key" ON "TokenLaunchConfig"("tokenId");
CREATE UNIQUE INDEX "TokenLaunchConfig_transactionHash_key" ON "TokenLaunchConfig"("transactionHash");
CREATE INDEX "TokenLaunchConfig_tokenAddress_idx" ON "TokenLaunchConfig"("tokenAddress");

ALTER TABLE "TokenLaunchConfig"
ADD CONSTRAINT "TokenLaunchConfig_tokenId_fkey"
FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE SET NULL ON UPDATE CASCADE;
