import { NextResponse } from "next/server";
import { parseQuoteQuery } from "@/lib/trading/validation";
import { getQuoteService } from "@/lib/trading/quote";
import { TradingError } from "@/lib/trading/types";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = parseQuoteQuery(searchParams);
    const quote = await getQuoteService().getQuote({
      tokenIn: query.tokenIn,
      tokenOut: query.tokenOut,
      amountIn: query.amountIn,
      slippageBps: query.slippageBps
    });

    return NextResponse.json(quote);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Quote failed.";
    const status = error instanceof TradingError ? error.status : 500;
    const code = error instanceof TradingError ? error.code : "QUOTE_FAILED";
    return NextResponse.json({ error: message, code }, { status });
  }
}
