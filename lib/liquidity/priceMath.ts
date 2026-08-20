import { isAddress } from "viem";
import { normalizeAddress } from "../tokenValidation";

export const Q96 = 2n ** 96n;
export const MAX_UINT160 = 2n ** 160n - 1n;

export type PriceDirection = "QUOTE_PER_TOKEN" | "TOKEN_PER_QUOTE";

export type PoolPriceInput = {
  tokenAddress: string;
  quoteTokenAddress: string;
  tokenDecimals: number;
  quoteTokenDecimals: number;
  initialPrice: string;
  priceDirection: PriceDirection;
};

export type PoolPriceResult = {
  token0: string;
  token1: string;
  priceToken1PerToken0: {
    numerator: string;
    denominator: string;
  };
  sqrtPriceX96: string;
};

export function sortTokenAddresses(tokenA: string, tokenB: string) {
  if (!isAddress(tokenA) || !isAddress(tokenB)) {
    throw new Error("token addresses must be valid Ethereum addresses");
  }

  const normalizedA = normalizeAddress(tokenA);
  const normalizedB = normalizeAddress(tokenB);

  if (normalizedA === normalizedB) {
    throw new Error("token addresses cannot be the same");
  }

  return normalizedA < normalizedB
    ? { token0: normalizedA, token1: normalizedB }
    : { token0: normalizedB, token1: normalizedA };
}

export function calculateInitialSqrtPriceX96(input: PoolPriceInput): PoolPriceResult {
  assertDecimals(input.tokenDecimals, "tokenDecimals");
  assertDecimals(input.quoteTokenDecimals, "quoteTokenDecimals");

  const token = normalizeAddress(input.tokenAddress);
  const quote = normalizeAddress(input.quoteTokenAddress);
  if (token === quote) {
    throw new Error("quote token cannot equal token");
  }

  const { token0, token1 } = sortTokenAddresses(token, quote);
  const { numerator: rawPriceNumerator, denominator: rawPriceDenominator } = parsePositiveDecimal(input.initialPrice);
  const tokenScale = 10n ** BigInt(input.tokenDecimals);
  const quoteScale = 10n ** BigInt(input.quoteTokenDecimals);

  let humanToken1PerToken0Numerator: bigint;
  let humanToken1PerToken0Denominator: bigint;

  if (input.priceDirection === "QUOTE_PER_TOKEN") {
    if (token0 === token && token1 === quote) {
      humanToken1PerToken0Numerator = rawPriceNumerator;
      humanToken1PerToken0Denominator = rawPriceDenominator;
    } else {
      humanToken1PerToken0Numerator = rawPriceDenominator;
      humanToken1PerToken0Denominator = rawPriceNumerator;
    }
  } else if (input.priceDirection === "TOKEN_PER_QUOTE") {
    if (token0 === token && token1 === quote) {
      humanToken1PerToken0Numerator = rawPriceDenominator;
      humanToken1PerToken0Denominator = rawPriceNumerator;
    } else {
      humanToken1PerToken0Numerator = rawPriceNumerator;
      humanToken1PerToken0Denominator = rawPriceDenominator;
    }
  } else {
    throw new Error("priceDirection must be QUOTE_PER_TOKEN or TOKEN_PER_QUOTE");
  }

  const token0Scale = token0 === token ? tokenScale : quoteScale;
  const token1Scale = token1 === token ? tokenScale : quoteScale;
  const amount1UnitsNumerator = humanToken1PerToken0Numerator * token1Scale;
  const amount1UnitsDenominator = humanToken1PerToken0Denominator * token0Scale;

  if (amount1UnitsNumerator <= 0n || amount1UnitsDenominator <= 0n) {
    throw new Error("initial price must be greater than 0");
  }

  const sqrtPriceX96 = integerSqrt((amount1UnitsNumerator * Q96 * Q96) / amount1UnitsDenominator);

  if (sqrtPriceX96 <= 0n) {
    throw new Error("sqrtPriceX96 must be greater than 0");
  }

  if (sqrtPriceX96 > MAX_UINT160) {
    throw new Error("sqrtPriceX96 exceeds uint160");
  }

  return {
    token0,
    token1,
    priceToken1PerToken0: {
      numerator: amount1UnitsNumerator.toString(),
      denominator: amount1UnitsDenominator.toString()
    },
    sqrtPriceX96: sqrtPriceX96.toString()
  };
}

export function parsePositiveDecimal(value: string) {
  if (typeof value !== "string") {
    throw new Error("price must be a decimal string");
  }

  const text = value.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(text)) {
    throw new Error("price must be a positive decimal");
  }

  const [wholeText, fractionText = ""] = text.split(".");
  const denominator = 10n ** BigInt(fractionText.length);
  const numerator = BigInt(wholeText) * denominator + BigInt(fractionText || "0");

  if (numerator <= 0n) {
    throw new Error("price must be greater than 0");
  }

  return { numerator, denominator };
}

export function integerSqrt(value: bigint) {
  if (value < 0n) {
    throw new Error("square root input cannot be negative");
  }

  if (value < 2n) {
    return value;
  }

  let left = 1n;
  let right = value;
  let answer = 1n;

  while (left <= right) {
    const middle = (left + right) / 2n;
    const square = middle * middle;

    if (square === value) {
      return middle;
    }

    if (square < value) {
      answer = middle;
      left = middle + 1n;
    } else {
      right = middle - 1n;
    }
  }

  return answer;
}

function assertDecimals(decimals: number, field: string) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`${field} must be an integer between 0 and 36`);
  }
}
