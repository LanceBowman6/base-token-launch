import {
  decodeEventLog,
  isAddress,
  type Address,
  type Hash
} from "viem";
import { PLATFORM_TOKEN_ABI, TOKEN_FACTORY_ABI } from "@/lib/contracts";
import { getBaseMainnetClient } from "@/lib/baseMainnetClient";
import { BASE_MAINNET_CHAIN_ID, normalizeAddress, type TokenCreateInput } from "@/lib/tokenValidation";

function getServerFactoryAddress() {
  const factoryAddress = process.env.TOKEN_FACTORY_ADDRESS || process.env.NEXT_PUBLIC_TOKEN_FACTORY_ADDRESS;

  if (!factoryAddress || !isAddress(factoryAddress)) {
    throw new Error("TOKEN_FACTORY_ADDRESS is not configured");
  }

  return normalizeAddress(factoryAddress);
}

export async function verifyTokenCreatedOnChain(input: TokenCreateInput) {
  const expectedFactory = getServerFactoryAddress();
  if (input.factoryAddress !== expectedFactory) {
    throw new Error("Factory address does not match configured TokenFactory");
  }

  if (input.chainId !== BASE_MAINNET_CHAIN_ID) {
    throw new Error("chainId must be 8453");
  }

  const client = getBaseMainnetClient();
  const receipt = await client.getTransactionReceipt({
    hash: input.transactionHash as Hash
  });

  if (receipt.status !== "success") {
    throw new Error("Transaction was not successful on Base Mainnet");
  }

  const event = receipt.logs
    .filter((log) => normalizeAddress(log.address) === expectedFactory)
    .map((log) => {
      try {
        return decodeEventLog({
          abi: TOKEN_FACTORY_ABI,
          data: log.data,
          topics: log.topics
        });
      } catch {
        return null;
      }
    })
    .find((log) => log?.eventName === "TokenCreated");

  if (!event || event.eventName !== "TokenCreated") {
    throw new Error("TokenCreated event was not found for configured TokenFactory");
  }

  const eventToken = normalizeAddress(event.args.token);
  const eventCreator = normalizeAddress(event.args.creator);

  if (eventToken !== input.address) {
    throw new Error("TokenCreated token does not match submitted token address");
  }

  if (eventCreator !== input.creatorAddress) {
    throw new Error("TokenCreated creator does not match submitted creator address");
  }

  if (event.args.name !== input.name) {
    throw new Error("TokenCreated name does not match submitted name");
  }

  if (event.args.symbol !== input.symbol) {
    throw new Error("TokenCreated symbol does not match submitted symbol");
  }

  if (event.args.totalSupply.toString() !== input.totalSupply) {
    throw new Error("TokenCreated totalSupply does not match submitted totalSupply");
  }

  if (receipt.blockNumber.toString() !== input.blockNumber) {
    throw new Error("Submitted blockNumber does not match transaction receipt");
  }

  const [chainName, chainSymbol, decimals, totalSupply] = await Promise.all([
    client.readContract({
      address: input.address as Address,
      abi: PLATFORM_TOKEN_ABI,
      functionName: "name"
    }),
    client.readContract({
      address: input.address as Address,
      abi: PLATFORM_TOKEN_ABI,
      functionName: "symbol"
    }),
    client.readContract({
      address: input.address as Address,
      abi: PLATFORM_TOKEN_ABI,
      functionName: "decimals"
    }),
    client.readContract({
      address: input.address as Address,
      abi: PLATFORM_TOKEN_ABI,
      functionName: "totalSupply"
    })
  ]);

  if (chainName !== input.name) {
    throw new Error("On-chain token name does not match submitted name");
  }

  if (chainSymbol !== input.symbol) {
    throw new Error("On-chain token symbol does not match submitted symbol");
  }

  if (decimals !== input.decimals) {
    throw new Error("On-chain token decimals does not match submitted decimals");
  }

  const expectedRawSupply = BigInt(input.totalSupply) * 10n ** BigInt(input.decimals);
  if (totalSupply !== expectedRawSupply) {
    throw new Error("On-chain totalSupply does not match expected raw token supply");
  }
}
