export const BASE_MAINNET_MARKET_CHAIN_ID = 8453;
export const GECKOTERMINAL_BASE_NETWORK = "base";
export const MARKET_DATA_SOURCE = "GECKOTERMINAL";

export type InternalMarketToken = {
  chainId: number;
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  logoUrl: string | null;
  priceUsd: string | null;
  priceChange24h: string | null;
  volume24hUsd: string | null;
  liquidityUsd: string | null;
  marketCapUsd: string | null;
  fdvUsd: string | null;
  source: string;
  lastSyncedAt: Date;
};

export type InternalPool = {
  chainId: number;
  address: string;
  dex: string;
  version: string | null;
  token0Address: string;
  token1Address: string;
  token0Symbol: string | null;
  token1Symbol: string | null;
  feeTier: number | null;
  priceUsd: string | null;
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  source: string;
  lastSyncedAt: Date;
};

export type OhlcvTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export type OhlcvRange = "1H" | "4H" | "1D" | "7D" | "30D";

export type InternalCandle = {
  tokenAddress: string;
  poolAddress: string;
  chainId: number;
  timeframe: OhlcvTimeframe;
  timestamp: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
  source: string;
};

export type MarketListQuery = {
  page: number;
  limit: number;
  skip: number;
};

export type MarketDataProvider = {
  getToken(address: string): Promise<{ token: InternalMarketToken | null; pools: InternalPool[] }>;
  getTokens(addresses: string[]): Promise<InternalMarketToken[]>;
  searchTokens?(query: string): Promise<{ tokens: InternalMarketToken[]; pools: InternalPool[] }>;
  getPool(address: string): Promise<InternalPool | null>;
  getPoolOhlcv(input: {
    tokenAddress: string;
    poolAddress: string;
    timeframe: OhlcvTimeframe;
    beforeTimestamp?: number;
    limit?: number;
  }): Promise<InternalCandle[]>;
};

export class MarketDataError extends Error {
  constructor(
    message: string,
    public readonly status = 502,
    public readonly code = "PROVIDER_ERROR"
  ) {
    super(message);
    this.name = "MarketDataError";
  }
}
