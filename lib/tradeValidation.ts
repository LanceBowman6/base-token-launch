import { getAddress, isAddress, isHash, type Address, type Hex } from "viem";
import { BASE_USDC_ADDRESS, TRADING_CHAIN_ID } from "./trading/constants";
import { normalizeAddress } from "./tokenValidation";

export type TradeSideInput = "BUY" | "SELL";

export type TradeCreateInput = {
  transactionHash: Hex;
  walletAddress: Address;
  chainId: number;
  tokenAddress: Address;
  tokenSymbol: string;
  side: TradeSideInput;
};

export type TradeListQuery = {
  wallet?: string;
  token?: string;
  side?: "BUY" | "SELL";
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
  skip: number;
};

export function validateTradeCreateInput(payload: unknown): TradeCreateInput {
  if (!payload || typeof payload !== "object") {
    throw new Error("Request body must be an object");
  }

  const input = payload as Partial<Record<keyof TradeCreateInput, unknown>>;
  const transactionHash = parseHash(input.transactionHash, "transactionHash");
  const walletAddress = parseAddress(input.walletAddress, "walletAddress");
  const tokenAddress = parseAddress(input.tokenAddress, "tokenAddress");
  const chainId = input.chainId;
  const side = input.side;
  const tokenSymbol = input.tokenSymbol;

  if (chainId !== TRADING_CHAIN_ID) {
    throw new Error("chainId must be 8453");
  }

  if (side !== "BUY" && side !== "SELL") {
    throw new Error("side must be BUY or SELL");
  }

  if (typeof tokenSymbol !== "string" || tokenSymbol.trim().length === 0 || tokenSymbol.trim().length > 32) {
    throw new Error("tokenSymbol is invalid");
  }

  return {
    transactionHash,
    walletAddress,
    chainId,
    tokenAddress,
    tokenSymbol: tokenSymbol.trim(),
    side
  };
}

export function parseTradeListQuery(searchParams: URLSearchParams): TradeListQuery {
  const walletValue = searchParams.get("wallet");
  const tokenValue = searchParams.get("token");
  const side = parseSide(searchParams.get("side"));
  const from = parseDate(searchParams.get("from"), "from");
  const to = parseDate(searchParams.get("to"), "to");
  const page = parsePositiveInteger(searchParams.get("page") || "1", "page");
  const limit = parsePositiveInteger(searchParams.get("limit") || "20", "limit");

  if (from && to && from > to) {
    throw new Error("from must be before to");
  }

  if (limit > 100) {
    throw new Error("limit must be between 1 and 100");
  }

  return {
    wallet: walletValue ? normalizeAddress(parseAddress(walletValue, "wallet")) : undefined,
    token: tokenValue ? normalizeAddress(parseAddress(tokenValue, "token")) : undefined,
    side,
    from,
    to,
    page,
    limit,
    skip: (page - 1) * limit
  };
}

function parseSide(value: string | null) {
  if (!value || value === "ALL") {
    return undefined;
  }

  if (value === "BUY" || value === "SELL") {
    return value;
  }

  throw new Error("side must be BUY, SELL, or ALL");
}

function parseDate(value: string | null, field: string) {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${field} must be a valid date`);
  }

  return date;
}

export function normalizeTradeHash(transactionHash: string) {
  if (!isHash(transactionHash)) {
    throw new Error("transactionHash is invalid");
  }

  return transactionHash.toLowerCase() as Hex;
}

export function getBaseScanTxUrl(transactionHash: string) {
  return `https://basescan.org/tx/${normalizeTradeHash(transactionHash)}`;
}

export function getTradeTokenPair(input: Pick<TradeCreateInput, "side" | "tokenAddress" | "tokenSymbol">) {
  if (input.side === "BUY") {
    return {
      inputTokenAddress: BASE_USDC_ADDRESS,
      outputTokenAddress: input.tokenAddress,
      inputTokenSymbol: "USDC",
      outputTokenSymbol: input.tokenSymbol
    };
  }

  return {
    inputTokenAddress: input.tokenAddress,
    outputTokenAddress: BASE_USDC_ADDRESS,
    inputTokenSymbol: input.tokenSymbol,
    outputTokenSymbol: "USDC"
  };
}

function parseAddress(value: unknown, field: string) {
  if (typeof value !== "string" || !isAddress(value)) {
    throw new Error(`${field} must be a valid Ethereum address`);
  }

  return getAddress(value);
}

function parseHash(value: unknown, field: string) {
  if (typeof value !== "string" || !isHash(value)) {
    throw new Error(`${field} must be a valid transaction hash`);
  }

  return value.toLowerCase() as Hex;
}

function parsePositiveInteger(value: string, field: string) {
  if (!/^\d+$/.test(value)) {
    throw new Error(`${field} must be a positive integer`);
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${field} must be greater than or equal to 1`);
  }

  return parsed;
}
