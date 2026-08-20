import type { MarketTokenRecord } from "@/components/MarketTokenCard";

export type TokenDisplaySort =
  | "trending"
  | "newest"
  | "oldest"
  | "name_asc"
  | "name_desc"
  | "volume_24h"
  | "liquidity"
  | "price_change_24h";

export function hasUsableMarketData(token: MarketTokenRecord) {
  return hasValue(token.priceUsd) || positiveValue(token.volume24hUsd) || positiveValue(token.liquidityUsd);
}

export function hasPriceChange(token: MarketTokenRecord) {
  return token.priceChange24h !== null && token.priceChange24h !== "" && Number.isFinite(Number(token.priceChange24h));
}

export function isTradableToken(token: MarketTokenRecord) {
  return token.tradable === true || token.marketStatus === "TRADABLE";
}

export function sortTokensForDisplay(tokens: MarketTokenRecord[], sort: TokenDisplaySort) {
  return [...tokens].sort((left, right) => {
    return (
      Number(hasUsableMarketData(right)) - Number(hasUsableMarketData(left)) ||
      Number(isTradableToken(right)) - Number(isTradableToken(left)) ||
      Number(hasPriceChange(right)) - Number(hasPriceChange(left)) ||
      compareWithinSort(left, right, sort)
    );
  });
}

export function formatMarketValue(value: string) {
  return value === "N/A" || value === "-" ? "N/A" : value;
}

function compareWithinSort(left: MarketTokenRecord, right: MarketTokenRecord, sort: TokenDisplaySort) {
  if (sort === "volume_24h") {
    return numberValue(right.volume24hUsd) - numberValue(left.volume24hUsd);
  }

  if (sort === "liquidity") {
    return numberValue(right.liquidityUsd) - numberValue(left.liquidityUsd);
  }

  if (sort === "price_change_24h") {
    return numberValue(right.priceChange24h) - numberValue(left.priceChange24h);
  }

  if (sort === "newest") {
    return dateValue(right.createdAt) - dateValue(left.createdAt);
  }

  if (sort === "oldest") {
    return dateValue(left.createdAt) - dateValue(right.createdAt);
  }

  if (sort === "name_asc") {
    return left.name.localeCompare(right.name);
  }

  if (sort === "name_desc") {
    return right.name.localeCompare(left.name);
  }

  return (
    numberValue(right.volume24hUsd) - numberValue(left.volume24hUsd) ||
    numberValue(right.liquidityUsd) - numberValue(left.liquidityUsd) ||
    numberValue(right.priceChange24h) - numberValue(left.priceChange24h)
  );
}

function hasValue(value: string | null | undefined) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function positiveValue(value: string | null | undefined) {
  return hasValue(value) && Number(value) > 0;
}

function numberValue(value: string | null | undefined) {
  return hasValue(value) ? Number(value) : Number.NEGATIVE_INFINITY;
}

function dateValue(value: string) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}
