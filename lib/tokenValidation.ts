import { isAddress, isHash, getAddress } from "viem";

export const BASE_MAINNET_CHAIN_ID = 8453;

export type TokenCreateInput = {
  address: string;
  name: string;
  symbol: string;
  totalSupply: string;
  decimals: number;
  creatorAddress: string;
  factoryAddress: string;
  transactionHash: string;
  blockNumber: string;
  chainId: number;
};

export function normalizeAddress(address: string) {
  return getAddress(address).toLowerCase();
}

export function validateTokenCreateInput(payload: unknown): TokenCreateInput {
  if (!payload || typeof payload !== "object") {
    throw new Error("Request body must be an object");
  }

  const input = payload as Partial<TokenCreateInput>;
  const required: Array<keyof TokenCreateInput> = [
    "address",
    "name",
    "symbol",
    "totalSupply",
    "decimals",
    "creatorAddress",
    "factoryAddress",
    "transactionHash",
    "blockNumber",
    "chainId"
  ];

  for (const key of required) {
    if (input[key] === undefined || input[key] === null || input[key] === "") {
      throw new Error(`${key} is required`);
    }
  }

  if (input.chainId !== BASE_MAINNET_CHAIN_ID) {
    throw new Error("chainId must be 8453");
  }

  if (typeof input.address !== "string" || !isAddress(input.address)) {
    throw new Error("Token address is invalid");
  }

  if (typeof input.creatorAddress !== "string" || !isAddress(input.creatorAddress)) {
    throw new Error("Creator address is invalid");
  }

  if (typeof input.factoryAddress !== "string" || !isAddress(input.factoryAddress)) {
    throw new Error("Factory address is invalid");
  }

  if (typeof input.transactionHash !== "string" || !isHash(input.transactionHash)) {
    throw new Error("Transaction hash is invalid");
  }

  if (typeof input.name !== "string" || input.name.trim().length === 0) {
    throw new Error("Token name cannot be empty");
  }

  if (typeof input.symbol !== "string" || input.symbol.trim().length === 0) {
    throw new Error("Symbol cannot be empty");
  }

  if (typeof input.totalSupply !== "string" || !/^[0-9]+$/.test(input.totalSupply) || BigInt(input.totalSupply) <= 0n) {
    throw new Error("Total supply must be a positive integer string");
  }

  if (input.decimals !== 18) {
    throw new Error("decimals must be 18");
  }

  if (typeof input.blockNumber !== "string" || !/^[0-9]+$/.test(input.blockNumber)) {
    throw new Error("blockNumber must be a positive integer string");
  }

  return {
    address: normalizeAddress(input.address),
    name: input.name.trim(),
    symbol: input.symbol.trim(),
    totalSupply: input.totalSupply,
    decimals: input.decimals,
    creatorAddress: normalizeAddress(input.creatorAddress),
    factoryAddress: normalizeAddress(input.factoryAddress),
    transactionHash: input.transactionHash.toLowerCase(),
    blockNumber: input.blockNumber,
    chainId: input.chainId
  };
}
