import { isAddress } from "viem";
import { normalizeAddress } from "../tokenValidation";
import { UNISWAP_V3_FEE_TIERS } from "../trading/constants";
import { parsePositiveDecimal, sortTokenAddresses } from "./priceMath";

export const LIQUIDITY_SLIPPAGE_BPS = 50n;
export const MAX_LIQUIDITY_SLIPPAGE_BPS = 500n;
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;

export type LiquidityMintInput = {
  tokenAddress: string;
  quoteTokenAddress: string;
  tokenDecimals: number;
  quoteTokenDecimals: number;
  feeTier: number;
  currentTick: number;
  tokenLiquidity: string;
  quoteLiquidity: string;
  recipient: string;
  deadline: bigint;
  slippageBps?: bigint;
};

export type LiquidityMintParams = {
  token0: string;
  token1: string;
  fee: number;
  tickLower: number;
  tickUpper: number;
  amount0Desired: string;
  amount1Desired: string;
  amount0Min: string;
  amount1Min: string;
  recipient: string;
  deadline: string;
  tokenAmountDesired: string;
  quoteAmountDesired: string;
  slippageBps: string;
};

export function getTickSpacing(feeTier: number) {
  if (feeTier === 100) {
    return 1;
  }

  if (feeTier === 500) {
    return 10;
  }

  if (feeTier === 3000) {
    return 60;
  }

  if (feeTier === 10000) {
    return 200;
  }

  throw new Error("feeTier must be 100, 500, 3000, or 10000");
}

export function calculateTickRange(currentTick: number, feeTier: number, widthSpacings = 100) {
  if (!Number.isInteger(currentTick)) {
    throw new Error("currentTick must be an integer");
  }

  if (!UNISWAP_V3_FEE_TIERS.includes(feeTier as 100 | 500 | 3000 | 10000)) {
    throw new Error("feeTier must be 100, 500, 3000, or 10000");
  }

  const spacing = getTickSpacing(feeTier);
  const usableCurrentTick = floorToSpacing(currentTick, spacing);
  const width = spacing * widthSpacings;
  const tickLower = clampTick(floorToSpacing(usableCurrentTick - width, spacing), spacing, "lower");
  const tickUpper = clampTick(ceilToSpacing(usableCurrentTick + width, spacing), spacing, "upper");

  if (tickLower >= tickUpper) {
    throw new Error("tickLower must be less than tickUpper");
  }

  if (currentTick < tickLower || currentTick > tickUpper) {
    throw new Error("current tick must be inside tick range");
  }

  return {
    tickLower,
    tickUpper,
    tickSpacing: spacing
  };
}

export function calculateLiquidityMintParams(input: LiquidityMintInput): LiquidityMintParams {
  if (!isAddress(input.recipient)) {
    throw new Error("recipient must be a valid address");
  }

  assertDecimals(input.tokenDecimals, "tokenDecimals");
  assertDecimals(input.quoteTokenDecimals, "quoteTokenDecimals");

  const token = normalizeAddress(input.tokenAddress);
  const quote = normalizeAddress(input.quoteTokenAddress);
  if (token === quote) {
    throw new Error("quote token cannot equal token");
  }

  const slippageBps = input.slippageBps ?? LIQUIDITY_SLIPPAGE_BPS;
  if (slippageBps < 0n || slippageBps > MAX_LIQUIDITY_SLIPPAGE_BPS) {
    throw new Error("liquidity slippage is out of range");
  }

  const { token0, token1 } = sortTokenAddresses(token, quote);
  const tokenAmountDesired = parseDecimalUnits(input.tokenLiquidity, input.tokenDecimals, "tokenLiquidity");
  const quoteAmountDesired = parseDecimalUnits(input.quoteLiquidity, input.quoteTokenDecimals, "quoteLiquidity");
  const amount0Desired = token0 === token ? tokenAmountDesired : quoteAmountDesired;
  const amount1Desired = token1 === token ? tokenAmountDesired : quoteAmountDesired;
  const amount0Min = applySlippage(amount0Desired, slippageBps);
  const amount1Min = applySlippage(amount1Desired, slippageBps);

  if (amount0Min <= 0n || amount1Min <= 0n) {
    throw new Error("minimum liquidity amounts must be greater than 0");
  }

  const { tickLower, tickUpper } = calculateTickRange(input.currentTick, input.feeTier);

  return {
    token0,
    token1,
    fee: input.feeTier,
    tickLower,
    tickUpper,
    amount0Desired: amount0Desired.toString(),
    amount1Desired: amount1Desired.toString(),
    amount0Min: amount0Min.toString(),
    amount1Min: amount1Min.toString(),
    recipient: normalizeAddress(input.recipient),
    deadline: input.deadline.toString(),
    tokenAmountDesired: tokenAmountDesired.toString(),
    quoteAmountDesired: quoteAmountDesired.toString(),
    slippageBps: slippageBps.toString()
  };
}

export function parseDecimalUnits(value: string, decimals: number, field: string) {
  assertDecimals(decimals, `${field}Decimals`);
  const { numerator, denominator } = parsePositiveDecimal(value);
  const scale = 10n ** BigInt(decimals);
  const units = (numerator * scale) / denominator;

  if (units <= 0n) {
    throw new Error(`${field} must be greater than 0`);
  }

  return units;
}

export function applySlippage(amount: bigint, slippageBps: bigint) {
  if (slippageBps < 0n || slippageBps > 10000n) {
    throw new Error("slippage is out of range");
  }

  return (amount * (10000n - slippageBps)) / 10000n;
}

function floorToSpacing(tick: number, spacing: number) {
  return Math.floor(tick / spacing) * spacing;
}

function ceilToSpacing(tick: number, spacing: number) {
  return Math.ceil(tick / spacing) * spacing;
}

function clampTick(tick: number, spacing: number, edge: "lower" | "upper") {
  const min = edge === "lower" ? Math.ceil(MIN_TICK / spacing) * spacing : Math.floor(MIN_TICK / spacing) * spacing;
  const max = edge === "lower" ? Math.ceil(MAX_TICK / spacing) * spacing : Math.floor(MAX_TICK / spacing) * spacing;
  return Math.min(Math.max(tick, min), max);
}

function assertDecimals(decimals: number, field: string) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`${field} must be an integer between 0 and 36`);
  }
}
