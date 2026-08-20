"use client";

import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { toCandlestickSeriesData, toVolumeSeriesData } from "@/lib/market-data/chartCandles";
import { formatUsd } from "@/lib/market-data/format";

const MIN_VISIBLE_CANDLES = 10;

type ChartRange = "1H" | "4H" | "1D" | "7D" | "30D";
type ChartTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

type Candle = {
  timestamp: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
};

type OhlcvResponse = {
  tokenAddress: string;
  poolAddress: string | null;
  timeframe: ChartTimeframe;
  range: ChartRange;
  candles: Candle[];
  source: string;
  cachedAt: string;
  isStale?: boolean;
  providerStatus?: string;
};

const TIMEFRAME_OPTIONS: { value: ChartTimeframe; label: string; range: ChartRange }[] = [
  { value: "1m", label: "1m", range: "1H" },
  { value: "5m", label: "5m", range: "4H" },
  { value: "15m", label: "15m", range: "1D" },
  { value: "1h", label: "1h", range: "7D" },
  { value: "4h", label: "4h", range: "30D" },
  { value: "1d", label: "1d", range: "30D" }
];

export function MarketChart({ tokenAddress, hasMarketData }: { tokenAddress: string; hasMarketData: boolean }) {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("15m");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "empty" | "error">(
    hasMarketData ? "loading" : "empty"
  );
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<{ poolAddress: string | null; cachedAt: string | null; source: string | null; isStale: boolean; providerStatus: string | null }>({
    poolAddress: null,
    cachedAt: null,
    source: null,
    isStale: false,
    providerStatus: null
  });
  const [reloadKey, setReloadKey] = useState(0);
  const selected = useMemo(() => TIMEFRAME_OPTIONS.find((option) => option.value === timeframe) || TIMEFRAME_OPTIONS[2], [timeframe]);
  const providerLabel = formatProviderStatus(meta.providerStatus, meta.source, meta.isStale);

  useEffect(() => {
    let active = true;

    async function loadChart() {
      if (!hasMarketData) {
        setCandles([]);
        setStatus("empty");
        setMeta({
          poolAddress: null,
          cachedAt: null,
          source: null,
          isStale: false,
          providerStatus: "NO_MARKET_DATA"
        });
        return;
      }

      setStatus("loading");

      try {
        const params = new URLSearchParams({
          timeframe,
          range: selected.range,
          limit: "300"
        });
        const response = await fetch(`/api/market/tokens/${tokenAddress}/ohlcv?${params.toString()}`);
        const body = (await response.json().catch(() => null)) as (OhlcvResponse & { error?: string; code?: string }) | null;

        if (!response.ok) {
          const code = body?.code ? `${body.code}: ` : "";
          throw new Error(`${code}${body?.error || "Unable to load market chart."}`);
        }

        if (active) {
          setCandles(body?.candles || []);
          setMeta({
            poolAddress: body?.poolAddress || null,
            cachedAt: body?.cachedAt || null,
            source: body?.source || null,
            isStale: Boolean(body?.isStale),
            providerStatus: body?.providerStatus || null
          });
          setError("");
          const candleCount = body?.candles?.length || 0;
          setStatus(candleCount >= MIN_VISIBLE_CANDLES ? "ready" : body?.providerStatus && body.providerStatus !== "NO_POOL" ? "error" : "empty");
          if (candleCount > 0 && candleCount < MIN_VISIBLE_CANDLES) {
            setError(`Not enough OHLCV candles from available pools. Candles: ${candleCount}.`);
          } else if (candleCount === 0 && body?.providerStatus && body.providerStatus !== "NO_POOL") {
            setError(`No usable Kline data is available. Latest provider status: ${body.providerStatus}.`);
          }
        }
      } catch (loadError) {
        if (active) {
          setCandles([]);
          setError(loadError instanceof Error ? loadError.message : "Unable to load market chart.");
          setStatus("error");
        }
      }
    }

    loadChart();

    return () => {
      active = false;
    };
  }, [hasMarketData, reloadKey, selected.range, timeframe, tokenAddress]);

  return (
    <section className="rounded-lg border border-line bg-white p-5 shadow-sm backdrop-blur">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-xl font-semibold text-ink">Price Chart</h3>
          <p className="mt-1 text-sm text-slate-600">OHLCV candles from the selected Base Mainnet pool.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md px-2.5 py-2 text-xs font-semibold ${providerBadgeClass(providerLabel)}`}>
            {providerLabel}
          </span>
          {TIMEFRAME_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`rounded-md border px-3 py-2 text-xs font-semibold transition ${
                timeframe === option.value
                  ? "border-baseBlue bg-baseBlue text-white shadow-sm"
                  : "border-line bg-white text-ink hover:border-mint"
              }`}
              onClick={() => setTimeframe(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5">
        {status === "loading" ? (
          <div className="flex h-[460px] items-center justify-center rounded-lg border border-line bg-slate-50 text-sm font-semibold text-slate-600">
            Chart Loading...
          </div>
        ) : status === "error" ? (
          <div className="flex min-h-[120px] flex-col justify-center rounded-lg border border-line bg-slate-50 p-4">
            <p className="break-words text-sm font-semibold text-red-600">{error || "Unable to load market chart."}</p>
            <button
              type="button"
              className="mt-4 w-fit rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Retry
            </button>
          </div>
        ) : status === "empty" ? (
          <div className="flex min-h-[120px] items-center justify-center rounded-lg border border-line bg-slate-50 text-sm font-semibold text-slate-600">
            No market data available.
          </div>
        ) : (
          <CandlestickChart candles={candles} meta={meta} />
        )}
      </div>
    </section>
  );
}

function CandlestickChart({
  candles,
  meta
}: {
  candles: Candle[];
  meta: { poolAddress: string | null; cachedAt: string | null; source: string | null; isStale: boolean; providerStatus: string | null };
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const [hovered, setHovered] = useState<Candle | null>(candles[candles.length - 1] || null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const chart = createChart(container, {
      height: 460,
      layout: {
        background: { type: ColorType.Solid, color: "#080d18" },
        textColor: "#a8b3c7"
      },
      grid: {
        vertLines: { color: "rgba(148, 163, 184, 0.12)" },
        horzLines: { color: "rgba(148, 163, 184, 0.12)" }
      },
      rightPriceScale: {
        borderColor: "rgba(148, 163, 184, 0.2)"
      },
      timeScale: {
        borderColor: "rgba(148, 163, 184, 0.2)",
        timeVisible: true,
        secondsVisible: false
      }
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#15803d",
      downColor: "#dc2626",
      borderUpColor: "#23c483",
      borderDownColor: "#f43f5e",
      wickUpColor: "#23c483",
      wickDownColor: "#f43f5e"
    });
    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: "#94a3b8",
      priceFormat: {
        type: "volume"
      },
      priceScaleId: "volume"
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: {
        top: 0.78,
        bottom: 0
      }
    });

    chartRef.current = chart;
    seriesRef.current = series;
    volumeSeriesRef.current = volumeSeries;

    const resize = () => {
      chart.applyOptions({ width: container.clientWidth });
    };

    resize();
    window.addEventListener("resize", resize);
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHovered(candles[candles.length - 1] || null);
        return;
      }

      const timestamp = Number(param.time);
      setHovered(candles.find((candle) => candle.timestamp === timestamp) || candles[candles.length - 1] || null);
    });

    return () => {
      window.removeEventListener("resize", resize);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [candles]);

  useEffect(() => {
    seriesRef.current?.setData(
      toCandlestickSeriesData(candles).map((candle) => ({
        ...candle,
        time: candle.time as UTCTimestamp
      }))
    );
    volumeSeriesRef.current?.setData(
      toVolumeSeriesData(candles).map((candle) => ({
        ...candle,
        time: candle.time as UTCTimestamp
      }))
    );
    chartRef.current?.timeScale().fitContent();
    setHovered(candles[candles.length - 1] || null);
  }, [candles]);

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-white">
      {meta.isStale ? (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
          Showing cached market data. Latest provider status: {meta.providerStatus || "PROVIDER_UNAVAILABLE"}.
        </div>
      ) : null}
      <div className="grid gap-3 border-b border-line p-4 text-sm sm:grid-cols-5">
        <ChartMetric label="Time" value={hovered ? formatChartTime(hovered.timestamp) : "N/A"} />
        <ChartMetric label="Open" value={formatUsd(hovered?.open)} />
        <ChartMetric label="High" value={formatUsd(hovered?.high)} />
        <ChartMetric label="Low" value={formatUsd(hovered?.low)} />
        <ChartMetric label="Close" value={formatUsd(hovered?.close)} />
      </div>
      <div ref={containerRef} className="h-[460px] w-full bg-[#080d18]" />
      <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-line px-4 py-3 text-xs font-semibold text-slate-600">
        <span>Volume {formatUsd(hovered?.volume)}</span>
        <span>·</span>
        <span>Source {meta.source || "N/A"}</span>
        <span>·</span>
        <span>Cached {meta.cachedAt ? new Date(meta.cachedAt).toLocaleTimeString() : "N/A"}</span>
      </div>
    </div>
  );
}

function ChartMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function formatChartTime(timestamp: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp * 1000));
}

function formatProviderStatus(providerStatus: string | null, source: string | null, isStale: boolean) {
  if (isStale) {
    return "STALE";
  }

  if (providerStatus === "NO_POOL" || providerStatus === "NO_MARKET_DATA") {
    return "NO_POOL";
  }

  if (source?.toUpperCase().includes("CACHE")) {
    return "CACHE";
  }

  if (source) {
    return "LIVE";
  }

  return "N/A";
}

function providerBadgeClass(status: string) {
  if (status === "LIVE" || status === "CACHE") {
    return "bg-green-100 text-green-700";
  }

  if (status === "STALE") {
    return "bg-amber-100 text-amber-700";
  }

  return "bg-slate-100 text-slate-600";
}
