-- CreateEnum
CREATE TYPE "TokenSource" AS ENUM ('PLATFORM_CREATED', 'IMPORTED');

-- AlterTable
ALTER TABLE "Token" ADD COLUMN "source" "TokenSource";

-- Backfill existing rows. Platform-created tokens have the configured
-- factory address and a platform creation transaction; everything else is imported.
UPDATE "Token"
SET "source" = CASE
  WHEN lower("factoryAddress") = lower('0x08AE4D3F3644C3bBCaD8a339EBb5110A44b1d5a5')
    AND "transactionHash" IS NOT NULL
  THEN 'PLATFORM_CREATED'::"TokenSource"
  ELSE 'IMPORTED'::"TokenSource"
END;

ALTER TABLE "Token" ALTER COLUMN "source" SET NOT NULL;
