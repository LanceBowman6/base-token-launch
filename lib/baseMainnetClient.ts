import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import { BASE_MAINNET_CHAIN_ID } from "./tokenValidation";

export const baseMainnet = {
  ...base,
  id: BASE_MAINNET_CHAIN_ID,
  rpcUrls: {
    default: { http: ["https://mainnet.base.org"] }
  }
} as const;

export function getBaseMainnetClient() {
  const rpcUrl = process.env.BASE_MAINNET_RPC_URL;

  if (!rpcUrl) {
    throw new Error("BASE_MAINNET_RPC_URL is not configured");
  }

  return createPublicClient({
    chain: {
      ...base,
      rpcUrls: {
        default: { http: [rpcUrl] }
      }
    },
    transport: http(rpcUrl)
  });
}
