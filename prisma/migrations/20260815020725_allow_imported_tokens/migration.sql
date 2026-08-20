-- AlterTable
ALTER TABLE "Token" ALTER COLUMN "creatorAddress" DROP NOT NULL,
ALTER COLUMN "factoryAddress" DROP NOT NULL,
ALTER COLUMN "transactionHash" DROP NOT NULL,
ALTER COLUMN "blockNumber" DROP NOT NULL;
