export type ChartCandleInput = {
  timestamp: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
};

export function toCandlestickSeriesData(candles: ChartCandleInput[]) {
  return candles.map((candle) => ({
    time: candle.timestamp,
    open: Number(candle.open),
    high: Number(candle.high),
    low: Number(candle.low),
    close: Number(candle.close)
  }));
}

export function toVolumeSeriesData(candles: ChartCandleInput[]) {
  return candles.map((candle) => ({
    time: candle.timestamp,
    value: Number(candle.volume || "0"),
    color: Number(candle.close) >= Number(candle.open) ? "rgba(21, 128, 61, 0.35)" : "rgba(220, 38, 38, 0.35)"
  }));
}
