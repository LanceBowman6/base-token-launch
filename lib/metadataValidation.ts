const METADATA_FIELDS = [
  "logoUrl",
  "description",
  "websiteUrl",
  "twitterUrl",
  "telegramUrl",
  "discordUrl"
] as const;

const FORBIDDEN_TOKEN_FIELDS = [
  "address",
  "name",
  "symbol",
  "totalSupply",
  "decimals",
  "creatorAddress",
  "factoryAddress",
  "transactionHash",
  "blockNumber",
  "chainId",
  "source",
  "id",
  "createdAt",
  "updatedAt"
];

type MetadataField = (typeof METADATA_FIELDS)[number];

export type TokenMetadataInput = Record<MetadataField, string | null>;

function normalizeOptionalString(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("Metadata fields must be strings or null");
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function assertSafeUrl(value: string | null, field: string) {
  if (!value) {
    return;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${field} must be a valid URL`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${field} must use http or https`);
  }
}

export function validateTokenMetadataInput(input: unknown): TokenMetadataInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Request body must be an object");
  }

  const record = input as Record<string, unknown>;
  const forbiddenField = FORBIDDEN_TOKEN_FIELDS.find((field) => field in record);

  if (forbiddenField) {
    throw new Error(`${forbiddenField} cannot be updated`);
  }

  const metadata = {
    logoUrl: normalizeOptionalString(record.logoUrl),
    description: normalizeOptionalString(record.description),
    websiteUrl: normalizeOptionalString(record.websiteUrl),
    twitterUrl: normalizeOptionalString(record.twitterUrl),
    telegramUrl: normalizeOptionalString(record.telegramUrl),
    discordUrl: normalizeOptionalString(record.discordUrl)
  };

  if (metadata.description && metadata.description.length > 1000) {
    throw new Error("description must be 1000 characters or fewer");
  }

  assertSafeUrl(metadata.logoUrl, "logoUrl");
  assertSafeUrl(metadata.websiteUrl, "websiteUrl");
  assertSafeUrl(metadata.twitterUrl, "twitterUrl");
  assertSafeUrl(metadata.telegramUrl, "telegramUrl");
  assertSafeUrl(metadata.discordUrl, "discordUrl");

  return metadata;
}
