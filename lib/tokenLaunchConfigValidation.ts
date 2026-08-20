import { isAddress } from "viem";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress } from "./tokenValidation";

export const TOKEN_DECIMALS = 18;
export const USDC_ADDRESS = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
export const WETH_ADDRESS = "0x4200000000000000000000000000000000000006";
export const UNISWAP_V3_DEX = "Uniswap V3";
export const VALID_FEE_TIERS = [100, 500, 3000, 10000] as const;
export const VALID_CONFIG_STATUSES = ["DRAFT", "READY"] as const;
export const RUNTIME_CONFIG_STATUSES = ["DRAFT", "READY", "CREATING", "EXECUTED", "FAILED"] as const;
export const VALID_PRICE_DIRECTIONS = ["QUOTE_PER_TOKEN", "TOKEN_PER_QUOTE"] as const;

type ConfigStatus = (typeof VALID_CONFIG_STATUSES)[number];
type FeeTier = (typeof VALID_FEE_TIERS)[number];
type PriceDirection = (typeof VALID_PRICE_DIRECTIONS)[number];

export type RewardConfig = {
  platformPercentage: string;
  creatorPercentage: string;
  communityPercentage: string;
};

export type LiquidityConfig = {
  quoteToken: typeof USDC_ADDRESS | typeof WETH_ADDRESS;
  dex: typeof UNISWAP_V3_DEX;
  feeTier: FeeTier;
  tokenLiquidity: string;
  quoteLiquidity: string;
  initialPrice: string;
  priceDirection: PriceDirection;
  initialPriceQuotePerToken: string;
};

export type AirdropRecipient = {
  address: string;
  amount: string;
};

export type AirdropConfig = {
  recipients: AirdropRecipient[];
};

export type TokenLaunchConfigInput = {
  chainId: number;
  name: string;
  symbol: string;
  totalSupply: string;
  decimals: number;
  logoUrl: string | null;
  description: string | null;
  websiteUrl: string | null;
  twitterUrl: string | null;
  telegramUrl: string | null;
  discordUrl: string | null;
  rewardsEnabled: boolean;
  liquidityEnabled: boolean;
  airdropEnabled: boolean;
  status: ConfigStatus;
  rewardsConfig: RewardConfig | null;
  liquidityConfig: LiquidityConfig | null;
  airdropConfig: AirdropConfig | null;
};

export type TokenAllocation = {
  totalSupply: string;
  rewards: string;
  liquidity: string;
  airdrop: string;
  remaining: string;
};

function requireObject(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Request body must be an object");
  }

  return input as Record<string, unknown>;
}

function normalizeOptionalString(value: unknown, field: string) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error(`${field} must be a string or null`);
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

function normalizePositiveIntegerString(value: unknown, field: string) {
  if (typeof value !== "string") {
    throw new Error(`${field} must be a positive integer string`);
  }

  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed) || BigInt(trimmed) <= 0n) {
    throw new Error(`${field} must be a positive integer string`);
  }

  return trimmed.replace(/^0+(?=\d)/, "");
}

function normalizeNonNegativeDecimal(value: unknown, field: string, maxFractionDigits = TOKEN_DECIMALS) {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error(`${field} must be a decimal string`);
  }

  const text = String(value).trim();
  const decimalPattern = new RegExp(`^(?:0|[1-9]\\d*)(?:\\.\\d{1,${maxFractionDigits}})?$`);
  if (!decimalPattern.test(text)) {
    throw new Error(`${field} must be a non-negative decimal`);
  }

  return text;
}

function normalizePositiveDecimal(value: unknown, field: string) {
  const text = normalizeNonNegativeDecimal(value, field);
  const [wholeText, fractionText = ""] = text.split(".");
  const whole = BigInt(wholeText);
  const fraction = BigInt(fractionText || "0");

  if (whole === 0n && fraction === 0n) {
    throw new Error(`${field} must be greater than 0`);
  }

  return text;
}

function parsePercentageBasisPoints(value: string, field: string) {
  const [wholeText, fractionText = ""] = value.split(".");
  const whole = BigInt(wholeText);
  const fraction = BigInt((fractionText + "0000").slice(0, 4));
  const basisPoints = whole * 10000n + fraction;

  if (basisPoints > 1000000n) {
    throw new Error(`${field} must be less than or equal to 100`);
  }

  return basisPoints;
}

function parseTokenAmountUnits(value: string, field: string) {
  const [wholeText, fractionText = ""] = value.split(".");
  const whole = BigInt(wholeText);
  const fraction = BigInt((fractionText + "0".repeat(TOKEN_DECIMALS)).slice(0, TOKEN_DECIMALS));
  const units = whole * 10n ** BigInt(TOKEN_DECIMALS) + fraction;

  if (units <= 0n) {
    throw new Error(`${field} must be greater than 0`);
  }

  return units;
}

function parseDecimalUnits(value: string, decimals: number, field: string) {
  const [wholeText, fractionText = ""] = value.split(".");
  const whole = BigInt(wholeText);
  const fraction = BigInt((fractionText + "0".repeat(decimals)).slice(0, decimals));
  const units = whole * 10n ** BigInt(decimals) + fraction;

  if (units <= 0n) {
    throw new Error(`${field} must be greater than 0`);
  }

  return units;
}

function getQuoteTokenDecimals(quoteToken: string) {
  return quoteToken === USDC_ADDRESS ? 6 : TOKEN_DECIMALS;
}

function percentageAmount(totalSupply: string, percentageBasisPoints: bigint) {
  return ((BigInt(totalSupply) * percentageBasisPoints) / 1000000n).toString();
}

function decimalWholeAmount(value: string) {
  return BigInt(value.split(".")[0] || "0");
}

function validateRewards(enabled: boolean, value: unknown): RewardConfig | null {
  if (!enabled) {
    return null;
  }

  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const rewards = {
    platformPercentage: normalizeNonNegativeDecimal(record.platformPercentage ?? "0", "platformPercentage", 4),
    creatorPercentage: normalizeNonNegativeDecimal(record.creatorPercentage ?? "0", "creatorPercentage", 4),
    communityPercentage: normalizeNonNegativeDecimal(record.communityPercentage ?? "0", "communityPercentage", 4)
  };

  const total =
    parsePercentageBasisPoints(rewards.platformPercentage, "platformPercentage") +
    parsePercentageBasisPoints(rewards.creatorPercentage, "creatorPercentage") +
    parsePercentageBasisPoints(rewards.communityPercentage, "communityPercentage");

  if (total > 1000000n) {
    throw new Error("Reward percentages must not exceed 100%");
  }

  return rewards;
}

function validateLiquidity(enabled: boolean, value: unknown): LiquidityConfig | null {
  if (!enabled) {
    return null;
  }

  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const quoteToken = typeof record.quoteToken === "string" ? normalizeAddress(record.quoteToken) : "";
  const feeTier = Number(record.feeTier);
  const tokenLiquidity = normalizeNonNegativeDecimal(record.tokenLiquidity, "tokenLiquidity");
  const quoteLiquidity = normalizeNonNegativeDecimal(record.quoteLiquidity, "quoteLiquidity");
  const initialPrice = normalizePositiveDecimal(record.initialPrice, "initialPrice");
  const priceDirection = typeof record.priceDirection === "string" ? record.priceDirection.toUpperCase() : "";

  if (quoteToken !== USDC_ADDRESS && quoteToken !== WETH_ADDRESS) {
    throw new Error("quoteToken must be USDC or WETH on Base Mainnet");
  }

  if (!VALID_FEE_TIERS.includes(feeTier as FeeTier)) {
    throw new Error("feeTier must be 100, 500, 3000, or 10000");
  }

  parseTokenAmountUnits(tokenLiquidity, "tokenLiquidity");
  parseDecimalUnits(quoteLiquidity, getQuoteTokenDecimals(quoteToken), "quoteLiquidity");

  if (!VALID_PRICE_DIRECTIONS.includes(priceDirection as PriceDirection)) {
    throw new Error("priceDirection must be QUOTE_PER_TOKEN or TOKEN_PER_QUOTE");
  }

  const initialPriceQuotePerToken =
    priceDirection === "QUOTE_PER_TOKEN"
      ? initialPrice
      : invertDecimalString(initialPrice, "initialPrice");

  return {
    quoteToken,
    dex: UNISWAP_V3_DEX,
    feeTier: feeTier as FeeTier,
    tokenLiquidity,
    quoteLiquidity,
    initialPrice,
    priceDirection: priceDirection as PriceDirection,
    initialPriceQuotePerToken
  };
}

function validateAirdrop(enabled: boolean, value: unknown, totalSupply: string): AirdropConfig | null {
  if (!enabled) {
    return null;
  }

  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const rawRecipients = Array.isArray(record.recipients) ? record.recipients : [];

  if (rawRecipients.length === 0) {
    throw new Error("Airdrop requires at least one recipient");
  }

  const seen = new Set<string>();
  let totalAirdrop = 0n;
  const recipients = rawRecipients.map((recipient, index) => {
    const item =
      recipient && typeof recipient === "object" && !Array.isArray(recipient)
        ? (recipient as Record<string, unknown>)
        : {};
    const address = typeof item.address === "string" && isAddress(item.address) ? normalizeAddress(item.address) : "";

    if (!address) {
      throw new Error(`recipients[${index}].address must be a valid Ethereum address`);
    }

    if (seen.has(address)) {
      throw new Error("Airdrop recipients must be unique");
    }

    seen.add(address);

    const amount = normalizeNonNegativeDecimal(item.amount, `recipients[${index}].amount`);
    totalAirdrop += parseTokenAmountUnits(amount, `recipients[${index}].amount`);

    return {
      address,
      amount
    };
  });

  if (totalAirdrop > BigInt(totalSupply) * 10n ** BigInt(TOKEN_DECIMALS)) {
    throw new Error("Total airdrop must not exceed total supply");
  }

  return { recipients };
}

export function calculateTokenAllocation(input: TokenLaunchConfigInput): TokenAllocation {
  const total = BigInt(input.totalSupply);
  const rewardsBasisPoints = input.rewardsConfig
    ? parsePercentageBasisPoints(input.rewardsConfig.platformPercentage, "platformPercentage") +
      parsePercentageBasisPoints(input.rewardsConfig.creatorPercentage, "creatorPercentage") +
      parsePercentageBasisPoints(input.rewardsConfig.communityPercentage, "communityPercentage")
    : 0n;
  const rewards = BigInt(percentageAmount(input.totalSupply, rewardsBasisPoints));
  const liquidity = input.liquidityConfig ? decimalWholeAmount(input.liquidityConfig.tokenLiquidity) : 0n;
  const airdrop = input.airdropConfig
    ? input.airdropConfig.recipients.reduce((sum, recipient) => sum + decimalWholeAmount(recipient.amount), 0n)
    : 0n;
  const allocated = rewards + liquidity + airdrop;

  if (rewards > total) {
    throw new Error("Rewards allocation must not exceed total supply");
  }

  if (liquidity > total) {
    throw new Error("Liquidity allocation must not exceed total supply");
  }

  if (airdrop > total) {
    throw new Error("Airdrop allocation must not exceed total supply");
  }

  if (allocated > total) {
    throw new Error("Configured allocation must not exceed total supply");
  }

  return {
    totalSupply: total.toString(),
    rewards: rewards.toString(),
    liquidity: liquidity.toString(),
    airdrop: airdrop.toString(),
    remaining: (total - allocated).toString()
  };
}

export function calculateQuoteLiquidityUnits({
  tokenLiquidity,
  initialPriceQuotePerToken,
  quoteDecimals
}: {
  tokenLiquidity: string;
  initialPriceQuotePerToken: string;
  quoteDecimals: number;
}) {
  const tokenUnits = parseDecimalUnits(tokenLiquidity, TOKEN_DECIMALS, "tokenLiquidity");
  const priceUnits = parseDecimalUnits(initialPriceQuotePerToken, quoteDecimals, "initialPrice");

  return ((tokenUnits * priceUnits) / 10n ** BigInt(TOKEN_DECIMALS)).toString();
}

function invertDecimalString(value: string, field: string) {
  const units = parseDecimalUnits(value, TOKEN_DECIMALS, field);
  const scale = 10n ** BigInt(TOKEN_DECIMALS);

  return formatDecimalUnits((scale * scale) / units, TOKEN_DECIMALS);
}

function formatDecimalUnits(units: bigint, decimals: number) {
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const fraction = units % scale;

  if (fraction === 0n) {
    return whole.toString();
  }

  return `${whole}.${fraction.toString().padStart(decimals, "0").replace(/0+$/, "")}`;
}

export function validateTokenLaunchConfigInput(payload: unknown): TokenLaunchConfigInput {
  const record = requireObject(payload);
  const name = normalizeOptionalString(record.name, "name");
  const symbol = normalizeOptionalString(record.symbol, "symbol");
  const totalSupply = normalizePositiveIntegerString(record.totalSupply, "totalSupply");
  const status = typeof record.status === "string" ? record.status.toUpperCase() : "DRAFT";

  if (!name) {
    throw new Error("Token name cannot be empty");
  }

  if (name.length > 80) {
    throw new Error("Token name must be 80 characters or fewer");
  }

  if (!symbol) {
    throw new Error("Symbol cannot be empty");
  }

  if (!/^[A-Z0-9]{1,12}$/.test(symbol.toUpperCase())) {
    throw new Error("Symbol must be 1-12 uppercase letters or numbers");
  }

  if (record.chainId !== BASE_MAINNET_CHAIN_ID) {
    throw new Error("chainId must be 8453");
  }

  if (record.decimals !== TOKEN_DECIMALS) {
    throw new Error("decimals must be 18");
  }

  if (!VALID_CONFIG_STATUSES.includes(status as ConfigStatus)) {
    throw new Error("status must be DRAFT or READY");
  }

  const metadata = {
    logoUrl: normalizeOptionalString(record.logoUrl, "logoUrl"),
    description: normalizeOptionalString(record.description, "description"),
    websiteUrl: normalizeOptionalString(record.websiteUrl, "websiteUrl"),
    twitterUrl: normalizeOptionalString(record.twitterUrl, "twitterUrl"),
    telegramUrl: normalizeOptionalString(record.telegramUrl, "telegramUrl"),
    discordUrl: normalizeOptionalString(record.discordUrl, "discordUrl")
  };

  if (metadata.description && metadata.description.length > 1000) {
    throw new Error("description must be 1000 characters or fewer");
  }

  for (const [field, value] of Object.entries(metadata)) {
    if (field !== "description") {
      assertSafeUrl(value, field);
    }
  }

  const rewardsEnabled = record.rewardsEnabled === true;
  const liquidityEnabled = record.liquidityEnabled === true;
  const airdropEnabled = record.airdropEnabled === true;
  const rewardsConfig = validateRewards(rewardsEnabled, record.rewardsConfig);
  const liquidityConfig = validateLiquidity(liquidityEnabled, record.liquidityConfig);
  const airdropConfig = validateAirdrop(airdropEnabled, record.airdropConfig, totalSupply);

  const input = {
    chainId: record.chainId,
    name,
    symbol: symbol.toUpperCase(),
    totalSupply,
    decimals: TOKEN_DECIMALS,
    ...metadata,
    rewardsEnabled,
    liquidityEnabled,
    airdropEnabled,
    status: status as ConfigStatus,
    rewardsConfig,
    liquidityConfig,
    airdropConfig
  };

  calculateTokenAllocation(input);
  return input;
}

export function assertConfigOwner(configCreatorAddress: string, authenticatedAddress: string) {
  if (normalizeAddress(configCreatorAddress) !== normalizeAddress(authenticatedAddress)) {
    throw new Error("You are not authorized to update this token launch configuration");
  }
}
