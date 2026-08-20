import { config as loadEnv } from "dotenv";
import { type Address, formatUnits } from "viem";
import { prisma } from "../lib/prisma";
import { getBaseMainnetClient } from "../lib/baseMainnetClient";
import { FEATURED_BASE_EXTERNAL_TOKENS } from "../lib/market-data/mainstreamTokens";
import { getMarketDataService } from "../lib/market-data/service";
import { getOhlcvService } from "../lib/market-data/ohlcv";
import { ERC20_TRADING_ABI } from "../lib/trading/abis";
import { BASE_USDC_ADDRESS, TRADING_CHAIN_ID } from "../lib/trading/constants";
import { getQuoteService } from "../lib/trading/quote";

loadEnv({ path: ".env.local" });

const QUOTE_AMOUNT_USDC = 10_000n;
const QUOTE_SAMPLE = new Set(["AERO", "VIRTUAL", "BRETT", "TOSHI", "DEGEN"]);

type CountSnapshot = {
  token: number;
  marketToken: number;
  pool: number;
  trade: number;
  tokenLaunchConfig: number;
  liquidityPosition: number;
};

async function main() {
  const before = await countDatabase();
  const client = getBaseMainnetClient();
  const chainId = Number(await client.getChainId());
  if (chainId !== TRADING_CHAIN_ID) {
    throw new Error(`Expected Base Mainnet chainId ${TRADING_CHAIN_ID}, received ${chainId}`);
  }

  const service = getMarketDataService();
  const ohlcvService = getOhlcvService();
  const quoteService = getQuoteService();
  const results = [];

  for (const featured of FEATURED_BASE_EXTERNAL_TOKENS) {
    const address = featured.address;
    const metadata = await readMetadata(client, address);

    if (!metadata.codePresent) {
      results.push({ featured, metadata, status: "SKIPPED_NO_CODE" });
      continue;
    }

    const [seeded] = await service.seedFeaturedExternalTokens([featured]);
    const quote = QUOTE_SAMPLE.has(featured.symbol)
      ? await readQuote(quoteService, address)
      : { status: "SKIPPED", code: null, amountOut: null };
    const kline = await readKline(ohlcvService, address);

    results.push({
      featured,
      metadata,
      status: seeded?.marketToken ? "IMPORTED" : "NOT_IMPORTED",
      bestPool: seeded?.bestPool || null,
      route: seeded?.route || null,
      tradable: Boolean(seeded?.tradable),
      quote,
      kline
    });
  }

  const after = await countDatabase();

  console.log(JSON.stringify({ chainId, before, after, results }, null, 2));
}

async function readMetadata(client: ReturnType<typeof getBaseMainnetClient>, address: Address) {
  const [code, name, symbol, decimals] = await Promise.all([
    client.getCode({ address }).catch(() => "0x"),
    client.readContract({ address, abi: ERC20_TRADING_ABI, functionName: "name" }).catch(() => null),
    client.readContract({ address, abi: ERC20_TRADING_ABI, functionName: "symbol" }).catch(() => null),
    client.readContract({ address, abi: ERC20_TRADING_ABI, functionName: "decimals" }).catch(() => null)
  ]);

  return {
    codePresent: Boolean(code && code !== "0x"),
    name: name === null ? null : String(name),
    symbol: symbol === null ? null : String(symbol),
    decimals: decimals === null ? null : Number(decimals)
  };
}

async function readQuote(quoteService: ReturnType<typeof getQuoteService>, tokenOut: Address) {
  try {
    const quote = await quoteService.getQuote({
      tokenIn: BASE_USDC_ADDRESS,
      tokenOut,
      amountIn: QUOTE_AMOUNT_USDC,
      slippageBps: 50
    });

    return {
      status: "PASS",
      code: null,
      amountOut: formatUnits(BigInt(quote.amountOutRaw), quote.tokenOutDecimals),
      route: quote.route.type,
      pools: quote.route.poolAddresses,
      feeTiers: quote.route.feeTiers
    };
  } catch (error) {
    return {
      status: "FAIL",
      code: error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : null,
      message: error instanceof Error ? error.message : "Quote failed"
    };
  }
}

async function readKline(ohlcvService: ReturnType<typeof getOhlcvService>, address: Address) {
  try {
    const result = await ohlcvService.getTokenOhlcv({
      address,
      timeframe: "15m",
      range: "1D",
      limit: 300
    });

    return {
      status: result.candles.length > 0 ? "PASS" : "FAIL",
      providerStatus: result.providerStatus,
      candles: result.candles.length,
      poolAddress: result.poolAddress
    };
  } catch (error) {
    return {
      status: "FAIL",
      providerStatus: error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : "PROVIDER_ERROR",
      candles: 0
    };
  }
}

async function countDatabase(): Promise<CountSnapshot> {
  const [token, marketToken, pool, trade, tokenLaunchConfig, liquidityPosition] = await Promise.all([
    prisma.token.count(),
    prisma.marketToken.count(),
    prisma.pool.count(),
    prisma.trade.count(),
    prisma.tokenLaunchConfig.count(),
    prisma.liquidityPosition.count()
  ]);

  return { token, marketToken, pool, trade, tokenLaunchConfig, liquidityPosition };
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
