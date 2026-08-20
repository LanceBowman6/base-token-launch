import { NextResponse } from "next/server";
import { getMarketDataService } from "@/lib/market-data/service";
import { MarketDataError } from "@/lib/market-data/types";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ address: string }> }
) {
  const startedAt = Date.now();
  const { address } = await params;
  const marks: Record<string, number> = {};
  const mark = (label: string) => {
    marks[label] = Date.now() - startedAt;
  };

  try {
    const service = getMarketDataService();
    const [token, platform, pools, marketState, tradableMarket] = await Promise.all([
      service.getCachedExploreToken(address).finally(() => mark("tokenCache")),
      service.getPlatformToken(address).finally(() => mark("platformToken")),
      service.listTokenPools(address).finally(() => mark("poolCache")),
      service.getTokenMarketState(address).finally(() => mark("marketState")),
      service.getCachedTokenTradableMarket(address).finally(() => mark("tradableCache"))
    ]);
    mark("allDataReady");

    if (!token) {
      console.info(`[TOKEN_VIEW_PERF] address=${address} status=404 total=${Date.now() - startedAt}ms marks=${JSON.stringify(marks)}`);
      return NextResponse.json(
        {
          error: "Market token not found",
          code: "TOKEN_NOT_FOUND",
          discoveryStatus: {
            providerStatus: "CACHE_MISS",
            rpcStatus: "CACHE_ONLY",
            errorCode: "TOKEN_NOT_FOUND"
          }
        },
        { status: 404 }
      );
    }

    console.info(`[TOKEN_VIEW_PERF] address=${token.address} status=200 total=${Date.now() - startedAt}ms marks=${JSON.stringify(marks)}`);
    return NextResponse.json({
      token,
      platform,
      pools,
      marketState,
      tradableMarket,
      discovery: null,
      discoveryStatus: {
        providerStatus: "CACHE_ONLY",
        rpcStatus: "CACHE_ONLY",
        errorCode: null
      },
      chainId: 8453
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Market token could not be loaded";
    const status = error instanceof MarketDataError ? error.status : 400;
    const code = error instanceof MarketDataError ? error.code : "INVALID_ADDRESS";
    console.info(`[TOKEN_VIEW_PERF] address=${address} status=${status} total=${Date.now() - startedAt}ms error=${code}`);
    return NextResponse.json({ error: message, code }, { status });
  }
}
