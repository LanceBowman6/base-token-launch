"use client";

import { useEffect, useMemo, useState } from "react";
import { type Address, isAddress } from "viem";
import { base } from "wagmi/chains";
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWaitForTransactionReceipt, useWriteContract } from "wagmi";
import { ERC20_TRADING_ABI, UNISWAP_V3_SWAP_ROUTER_02_ABI } from "@/lib/trading/abis";
import { BASE_USDC_ADDRESS, SLIPPAGE_BPS_OPTIONS, TRADING_CHAIN_ID, UNISWAP_V3_SWAP_ROUTER_02_ADDRESS } from "@/lib/trading/constants";
import { buildSwapRouterCall, getAllowanceStatus, getQuoteErrorMessage, getSwapDeadline, isAmountWithinBalance, isWritePending } from "@/lib/trading/swap";
import { BASE_BUILDER_DATA_SUFFIX } from "@/lib/baseBuilderAttribution";
import { formatTokenAmount, parseTokenUnits, shortAddress } from "@/lib/utils";

type TradeSide = "buy" | "sell";
type TradeStatus =
  | "idle"
  | "quoting"
  | "quote_ready"
  | "approval_required"
  | "approving"
  | "approval_confirming"
  | "approved"
  | "ready_to_swap"
  | "swap_simulating"
  | "waiting_wallet"
  | "swap_submitted"
  | "swap_confirming"
  | "success"
  | "rejected"
  | "failed";

type QuoteResponse = {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: string;
  amountOut: string;
  amountInRaw: string;
  amountOutRaw: string;
  minimumReceived: string;
  minimumReceivedRaw: string;
  priceImpact: string | null;
  feeTier: number;
  pool: Address;
  fee: number;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  slippageBps: number;
  chainId: number;
  route: {
    type: "direct" | "two_hop";
    tokens: Address[];
    feeTiers: number[];
    poolAddresses: Address[];
  };
  gasEstimate: string | null;
  quotedAt: string;
  expiresAt: string;
};

type SavedTradeResponse = {
  trade: {
    transactionHash: string;
    side: "BUY" | "SELL";
    tokenAddress: string;
    tokenSymbol: string;
    amountIn: string;
    amountOut: string | null;
    inputTokenSymbol: string;
    outputTokenSymbol: string;
    blockNumber: string | null;
    timestamp: string | null;
  };
  code?: string;
};

export function TradingPanel({
  tokenAddress,
  tokenSymbol,
  tokenDecimals,
  hasMarketData
}: {
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  hasMarketData: boolean;
}) {
  const token = isAddress(tokenAddress) ? (tokenAddress as Address) : null;
  const { address, chainId, isConnected } = useAccount();
  const { switchChain, isPending: switchingNetwork } = useSwitchChain();
  const publicClient = usePublicClient({ chainId: base.id });
  const { writeContractAsync } = useWriteContract();
  const [side, setSide] = useState<TradeSide>("buy");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState<(typeof SLIPPAGE_BPS_OPTIONS)[number]>(50);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [status, setStatus] = useState<TradeStatus>("idle");
  const [message, setMessage] = useState("");
  const [approvalHash, setApprovalHash] = useState<Address | `0x${string}` | null>(null);
  const [swapHash, setSwapHash] = useState<Address | `0x${string}` | null>(null);
  const [lastSwap, setLastSwap] = useState<QuoteResponse | null>(null);
  const [lastDeadline, setLastDeadline] = useState<bigint | null>(null);
  const [recordingTrade, setRecordingTrade] = useState(false);
  const [tradeRecordMessage, setTradeRecordMessage] = useState("");
  const [savedTrade, setSavedTrade] = useState<SavedTradeResponse["trade"] | null>(null);
  const [quoteErrorCode, setQuoteErrorCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const tokenIn = side === "buy" ? BASE_USDC_ADDRESS : token;
  const tokenOut = side === "buy" ? token : BASE_USDC_ADDRESS;
  const inputSymbol = side === "buy" ? "USDC" : tokenSymbol;
  const outputSymbol = side === "buy" ? tokenSymbol : "USDC";
  const inputDecimals = side === "buy" ? 6 : tokenDecimals;
  const outputDecimals = side === "buy" ? tokenDecimals : 6;
  const rawAmount = useMemo(() => {
    try {
      return amount ? parseTokenUnits(amount, inputDecimals) : 0n;
    } catch {
      return null;
    }
  }, [amount, inputDecimals]);

  const { data: allowance, refetch: refetchAllowance, isLoading: allowanceLoading } = useReadContract({
    address: tokenIn || undefined,
    abi: ERC20_TRADING_ABI,
    functionName: "allowance",
    args: address && tokenIn ? [address, UNISWAP_V3_SWAP_ROUTER_02_ADDRESS] : undefined,
    chainId: base.id,
    query: {
      enabled: Boolean(isConnected && address && tokenIn && rawAmount && rawAmount > 0n)
    }
  });
  const { data: usdcBalance, refetch: refetchUsdcBalance } = useReadContract({
    address: BASE_USDC_ADDRESS,
    abi: ERC20_TRADING_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: base.id,
    query: {
      enabled: Boolean(isConnected && address)
    }
  });
  const { data: tokenBalance, refetch: refetchTokenBalance } = useReadContract({
    address: token || undefined,
    abi: ERC20_TRADING_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: base.id,
    query: {
      enabled: Boolean(isConnected && address && token)
    }
  });
  const approvalReceipt = useWaitForTransactionReceipt({
    hash: approvalHash || undefined,
    chainId: base.id
  });
  const swapReceipt = useWaitForTransactionReceipt({
    hash: swapHash || undefined,
    chainId: base.id
  });
  const actionDisabled = isWritePending(status);
  const hasAllowance = typeof allowance === "bigint" && typeof rawAmount === "bigint" && allowance >= rawAmount;
  const allowanceStatus = getAllowanceStatus(allowance, rawAmount);
  const quoteExpired = quote ? nowMs > Date.parse(quote.expiresAt) : false;
  const inputBalance = side === "buy" ? usdcBalance : tokenBalance;
  const hasEnoughBalance = isAmountWithinBalance(rawAmount, inputBalance);
  const amountError =
    rawAmount === null
      ? "INVALID_AMOUNT: Enter a valid amount using the token decimals."
      : rawAmount <= 0n
        ? "INVALID_AMOUNT: Enter an amount greater than 0."
        : typeof inputBalance === "bigint" && !hasEnoughBalance
          ? `INVALID_AMOUNT: Amount exceeds your ${inputSymbol} balance.`
          : "";
  const quoteStateLabel = status === "quoting" ? "Quoting" : quoteExpired ? "Quote Expired" : quote ? "Quote Success" : quoteErrorCode ? quoteErrorCode : "Idle";
  const canFetchQuote =
    hasMarketData &&
    isConnected &&
    chainId === TRADING_CHAIN_ID &&
    typeof rawAmount === "bigint" &&
    rawAmount > 0n &&
    typeof inputBalance === "bigint" &&
    hasEnoughBalance;
  const canSwap = Boolean(quote && !quoteExpired && hasAllowance && !amountError && !actionDisabled);

  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setQuote(null);
    setStatus("idle");
    setMessage("");
    setApprovalHash(null);
    setSwapHash(null);
    setLastSwap(null);
    setLastDeadline(null);
    setRecordingTrade(false);
    setTradeRecordMessage("");
    setSavedTrade(null);
    setQuoteErrorCode(null);
  }, [amount, side, slippageBps, tokenAddress]);

  useEffect(() => {
    if (approvalReceipt.isLoading) {
      setStatus("approval_confirming");
      setMessage("Waiting for approval confirmation.");
      return;
    }

    if (approvalReceipt.isSuccess) {
      setStatus("approved");
      setMessage("Approval confirmed.");
      refetchAllowance();
    } else if (approvalReceipt.isError) {
      setStatus("failed");
      setMessage("Approval failed.");
    }
  }, [approvalReceipt.isError, approvalReceipt.isSuccess, refetchAllowance]);

  useEffect(() => {
    if (swapReceipt.isLoading) {
      setStatus("swap_confirming");
      setMessage("Waiting for swap confirmation.");
      return;
    }

    if (swapReceipt.isSuccess) {
      setStatus("success");
      setMessage("Swap successful.");
      setLastSwap(quote);
      refetchAllowance();
      refetchUsdcBalance();
      refetchTokenBalance();

      if (swapHash && quote && address && token) {
        recordTrade({ transactionHash: swapHash, quote });
      }
    } else if (swapReceipt.isError) {
      setStatus("failed");
      setMessage("Transaction failed.");
    } else if (swapHash) {
      setStatus("swap_confirming");
    }
  }, [address, quote, refetchAllowance, refetchTokenBalance, refetchUsdcBalance, swapHash, swapReceipt.isError, swapReceipt.isLoading, swapReceipt.isSuccess, token]);

  useEffect(() => {
    if (quote && allowanceStatus === "sufficient" && status === "approved") {
      setStatus("ready_to_swap");
      setMessage("Ready to swap.");
    }
  }, [allowanceStatus, quote, status]);

  async function requestQuote({ silent = false }: { silent?: boolean } = {}) {
    if (!token || !tokenIn || !tokenOut) {
      setStatus("failed");
      setQuoteErrorCode("INVALID_TOKEN");
      setMessage(getQuoteErrorMessage("INVALID_TOKEN"));
      return null;
    }

    if (!hasMarketData) {
      setStatus("failed");
      setQuoteErrorCode("NO_LIQUIDITY");
      setMessage(getQuoteErrorMessage("NO_LIQUIDITY"));
      return null;
    }

    if (!rawAmount || rawAmount <= 0n) {
      setStatus("failed");
      setQuoteErrorCode("INVALID_AMOUNT");
      setMessage(getQuoteErrorMessage("INVALID_AMOUNT"));
      return null;
    }

    if (amountError) {
      setStatus("failed");
      setQuoteErrorCode("INVALID_AMOUNT");
      setMessage(amountError);
      return null;
    }

    if (!silent) {
      setStatus("quoting");
      setMessage("");
      setQuote(null);
      setApprovalHash(null);
      setSwapHash(null);
      setLastSwap(null);
      setTradeRecordMessage("");
      setSavedTrade(null);
    }
    setQuoteErrorCode(null);

    try {
      const params = new URLSearchParams({
        tokenIn,
        tokenOut,
        amountIn: rawAmount.toString(),
        slippage: String(slippageBps),
        chainId: String(TRADING_CHAIN_ID)
      });
      const response = await fetch(`/api/trading/quote?${params.toString()}`);
      const body = await response.json();

      if (!response.ok) {
        const detail = getQuoteErrorMessage(body.code, body.error || "Quote unavailable");
        throw new Error(detail);
      }

      const nextQuote = body as QuoteResponse;
      setQuote(nextQuote);
      if (!silent) {
        setStatus(allowanceStatus === "sufficient" ? "quote_ready" : "approval_required");
        setMessage(allowanceStatus === "sufficient" ? "Quote ready." : `Approval required for ${inputSymbol}.`);
      }
      return nextQuote;
    } catch (error) {
      setStatus("failed");
      const detail = error instanceof Error ? error.message : getQuoteErrorMessage("UNKNOWN_ERROR");
      const code = detail.split(":")[0] || "UNKNOWN_ERROR";
      setQuoteErrorCode(code);
      setMessage(detail);
      return null;
    }
  }

  async function fetchQuote() {
    await requestQuote();
  }

  async function recordTrade({ transactionHash, quote }: { transactionHash: string; quote: QuoteResponse }) {
    setRecordingTrade(true);
    setTradeRecordMessage("");

    try {
      const response = await fetch("/api/trades", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          transactionHash,
          walletAddress: address,
          chainId: TRADING_CHAIN_ID,
          tokenAddress: token,
          tokenSymbol,
          side: side.toUpperCase()
        })
      });
      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(body?.code || body?.error || "Trade record failed.");
      }

      const saved = body as SavedTradeResponse;
      setSavedTrade(saved.trade);
      setTradeRecordMessage(saved.code === "TRADE_ALREADY_RECORDED" ? "Trade already recorded." : "Trade recorded.");
    } catch (error) {
      setTradeRecordMessage(error instanceof Error ? `Swap successful, but trade record failed: ${error.message}` : "Swap successful, but trade record failed.");
    } finally {
      setRecordingTrade(false);
    }
  }

  async function retryRecordTrade() {
    if (!swapHash || !lastSwap) {
      return;
    }

    await recordTrade({ transactionHash: swapHash, quote: lastSwap });
  }

  async function approve() {
    if (!tokenIn || !rawAmount || !quote) {
      return;
    }

    setStatus("approving");
    setMessage("Confirm approval in your wallet.");

    try {
      const hash = await writeContractAsync({
        address: tokenIn,
        abi: ERC20_TRADING_ABI,
        functionName: "approve",
        args: [UNISWAP_V3_SWAP_ROUTER_02_ADDRESS, rawAmount],
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });
      setApprovalHash(hash);
      setStatus("approval_confirming");
      setMessage("Approval submitted. Waiting for confirmation.");
    } catch (error) {
      setStatus(isUserRejected(error) ? "rejected" : "failed");
      setMessage(isUserRejected(error) ? getQuoteErrorMessage("USER_REJECTED") : "APPROVAL_FAILED: Approval failed.");
    }
  }

  async function swap() {
    if (!quote || !tokenIn || !tokenOut || !address || quoteExpired || allowanceStatus !== "sufficient" || !publicClient) {
      setStatus("failed");
      setMessage(quoteExpired ? "Quote expired. Refresh quote." : allowanceStatus !== "sufficient" ? getQuoteErrorMessage("INSUFFICIENT_ALLOWANCE") : "Quote is not ready.");
      return;
    }

    setStatus("quoting");
    setMessage("Refreshing quote before swap.");
    const refreshedQuote = await requestQuote({ silent: true });
    if (!refreshedQuote) {
      return;
    }

    const deadline = getSwapDeadline();
    const routerCall = buildSwapRouterCall({ quote: refreshedQuote, recipient: address, deadline });

    setStatus("swap_simulating");
    setMessage("Simulating swap.");
    setLastDeadline(deadline);

    try {
      await publicClient.simulateContract({
        account: address,
        address: UNISWAP_V3_SWAP_ROUTER_02_ADDRESS,
        abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
        functionName: routerCall.functionName,
        args: routerCall.args
      });
      setStatus("waiting_wallet");
      setMessage("Confirm swap in your wallet.");
      const hash = await writeContractAsync({
        address: UNISWAP_V3_SWAP_ROUTER_02_ADDRESS,
        abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
        functionName: routerCall.functionName,
        args: routerCall.args,
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });
      setSwapHash(hash);
      setStatus("swap_submitted");
      setMessage("Swap submitted. Waiting for confirmation.");
    } catch (error) {
      setStatus(isUserRejected(error) ? "rejected" : "failed");
      setMessage(isUserRejected(error) ? getQuoteErrorMessage("USER_REJECTED") : getQuoteErrorMessage("SWAP_SIMULATION_FAILED"));
    }
  }

  function setMaxAmount() {
    if (typeof inputBalance !== "bigint") {
      return;
    }

    setAmount(formatTokenAmount(inputBalance, inputDecimals).replace(/,/g, ""));
  }

  return (
    <section className="rounded-lg border border-line bg-white p-5 shadow-sm backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold text-ink">Trade</h3>
          <p className="mt-1 text-sm font-semibold text-slate-600">{inputSymbol} {"->"} {outputSymbol}</p>
        </div>
        <div className="inline-flex rounded-md border border-line bg-slate-50 p-1">
          {(["buy", "sell"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`rounded px-4 py-2 text-sm font-semibold capitalize ${
                side === value ? "bg-baseBlue text-white shadow-sm" : "text-slate-600 hover:text-ink"
              }`}
              onClick={() => setSide(value)}
              disabled={actionDisabled}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {!hasMarketData ? (
        <div className="mt-5 rounded-md border border-line bg-slate-50 p-4 text-sm font-semibold text-slate-600">
          Trading unavailable. No Uniswap V3 liquidity available.
        </div>
      ) : null}

      <div className="mt-4 grid gap-3">
        {isConnected ? (
          <div className="grid gap-3 rounded-md border border-line bg-slate-50 p-3 text-sm sm:grid-cols-2">
            <TradeMetric label="USDC Balance" value={typeof usdcBalance === "bigint" ? `${formatTokenAmount(usdcBalance, 6)} USDC` : "Loading"} />
            <TradeMetric
              label={`${tokenSymbol} Balance`}
              value={typeof tokenBalance === "bigint" ? `${formatTokenAmount(tokenBalance, tokenDecimals)} ${tokenSymbol}` : "Loading"}
            />
          </div>
        ) : null}

        <label>
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">You Pay</span>
          <div className="flex rounded-md border border-line bg-slate-50">
            <input
              className="min-w-0 flex-1 rounded-l-md bg-transparent px-3 py-3 text-sm outline-none placeholder:text-slate-500"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.0"
              disabled={actionDisabled}
            />
            <button
              type="button"
              className="border-l border-line px-3 py-3 text-xs font-semibold text-baseBlue disabled:cursor-not-allowed disabled:text-slate-400"
              onClick={setMaxAmount}
              disabled={actionDisabled || typeof inputBalance !== "bigint"}
            >
              Max
            </button>
            <span className="border-l border-line px-3 py-3 text-sm font-semibold text-ink">{inputSymbol}</span>
          </div>
          {amountError ? <span className="mt-2 block text-xs font-semibold text-red-700">{amountError}</span> : null}
        </label>

          <div className="rounded-md border border-line bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">You Receive</p>
          <p className="mt-1 break-all text-sm font-semibold text-ink">
            {quote && !quoteExpired ? `${formatTokenAmount(BigInt(quote.amountOut), outputDecimals)} ${outputSymbol}` : `Quote required ${outputSymbol}`}
          </p>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Slippage</p>
          <div className="flex flex-wrap gap-2">
            {SLIPPAGE_BPS_OPTIONS.map((value) => (
              <button
                key={value}
                type="button"
                className={`rounded-md border px-3 py-2 text-xs font-semibold ${
                  slippageBps === value ? "border-baseBlue bg-blue-50 text-baseBlue" : "border-line bg-white text-ink hover:border-mint"
                }`}
                onClick={() => setSlippageBps(value)}
                disabled={actionDisabled}
              >
                {value / 100}%
              </button>
            ))}
          </div>
          {slippageBps >= 500 ? (
            <p className="mt-2 text-xs font-semibold text-amber-700">High slippage may result in unfavorable execution.</p>
          ) : null}
        </div>

        {quote ? (
          <div className="rounded-md border border-line bg-slate-50 p-3 text-sm">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quote Summary</p>
            <div className="grid gap-2">
              <QuoteRow label="Quote Status" value={quoteStateLabel} />
              <QuoteRow label="Route" value={quote.route.tokens.map((item) => shortAddress(item)).join(" -> ")} />
              <QuoteRow label="Fee" value={`${quote.feeTier / 10000}%`} />
              <QuoteRow label="Minimum" value={quoteExpired ? "Refresh quote required" : `${formatTokenAmount(BigInt(quote.minimumReceived), outputDecimals)} ${outputSymbol}`} />
              <QuoteRow label="Gas" value={quote.gasEstimate || "N/A"} />
              <QuoteRow label="Pool" value={quote.route.poolAddresses.map((item) => shortAddress(item)).join(" -> ")} />
              <QuoteRow label="Expires" value={new Date(quote.expiresAt).toLocaleTimeString()} />
            </div>
          </div>
        ) : null}
        {!quote ? (
          <div className="rounded-md border border-line bg-slate-50 p-3 text-sm">
            <QuoteRow label="Quote Status" value={quoteStateLabel} />
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          {!isConnected ? (
            <div className="rounded-md border border-line bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-600">
              Connect wallet to trade.
            </div>
          ) : chainId !== TRADING_CHAIN_ID ? (
            <button
              type="button"
              className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
              disabled={switchingNetwork}
              onClick={() => switchChain({ chainId: base.id })}
            >
              {switchingNetwork ? "Switching..." : "Switch to Base Mainnet"}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="rounded-md border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-mint disabled:cursor-not-allowed disabled:opacity-60"
                disabled={actionDisabled || !canFetchQuote}
                onClick={fetchQuote}
              >
                {status === "quoting" ? "Fetching Quote..." : "Get Quote"}
              </button>
              {quote && allowanceStatus === "insufficient" ? (
                <button
                  type="button"
                  className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={actionDisabled || allowanceLoading}
                  onClick={approve}
                >
                  {status === "approving" || status === "approval_confirming" ? "Approving..." : `Approve ${inputSymbol}`}
                </button>
              ) : null}
              {quote && hasAllowance ? (
                <button
                  type="button"
                  className="rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={!canSwap}
                  onClick={swap}
                >
                  {status === "swap_simulating"
                    ? "Simulating..."
                    : status === "waiting_wallet" || status === "swap_submitted" || status === "swap_confirming"
                      ? "Swapping..."
                      : "Swap"}
                </button>
              ) : null}
            </>
          )}
        </div>

        {message ? <p className={`text-sm font-semibold ${status === "failed" || status === "rejected" ? "text-red-700" : "text-slate-700"}`}>{message}</p> : null}
        {quoteExpired && quote ? <p className="text-sm font-semibold text-amber-700">Quote expired. Refresh quote.</p> : null}
        {lastDeadline ? <p className="text-xs font-semibold text-slate-500">Swap deadline: {new Date(Number(lastDeadline) * 1000).toLocaleTimeString()}</p> : null}
        {status === "success" && lastSwap ? (
          <details className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm">
            <summary className="cursor-pointer font-semibold text-emerald-800">Swap Successful</summary>
            <div className="mt-3 grid gap-2 text-emerald-900 md:grid-cols-2">
              <TradeMetric label="Token" value={`${tokenSymbol} ${shortAddress(tokenAddress)}`} />
              <TradeMetric label="Side" value={side === "buy" ? "Buy" : "Sell"} />
              <TradeMetric label="Amount In" value={`${formatTokenAmount(BigInt(lastSwap.amountIn), inputDecimals)} ${inputSymbol}`} />
              <TradeMetric label="Amount Out" value={`${formatTokenAmount(BigInt(lastSwap.amountOut), outputDecimals)} ${outputSymbol}`} />
              <TradeMetric label="Minimum Received" value={`${formatTokenAmount(BigInt(lastSwap.minimumReceived), outputDecimals)} ${outputSymbol}`} />
              <TradeMetric label="Route" value={lastSwap.route.tokens.map((item) => shortAddress(item)).join(" -> ")} />
              {savedTrade ? <TradeMetric label="Block" value={savedTrade.blockNumber || "N/A"} /> : null}
              {savedTrade ? <TradeMetric label="Time" value={savedTrade.timestamp ? new Date(savedTrade.timestamp).toLocaleString() : "N/A"} /> : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              {swapHash ? (
                <a
                  href={`https://basescan.org/tx/${swapHash}`}
                  target="_blank"
                  rel="noreferrer"
                className="rounded-md bg-white px-4 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-300"
                >
                  BaseScan
                </a>
              ) : null}
              {savedTrade ? (
                <a
                  href={`/trades/${savedTrade.transactionHash}`}
                className="rounded-md bg-white px-4 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-300"
                >
                  View Trade
                </a>
              ) : null}
              <button
                type="button"
                className="rounded-md border border-emerald-300 bg-white px-4 py-2 text-xs font-semibold text-emerald-800"
                onClick={() => {
                  setQuote(null);
                  setStatus("idle");
                  setMessage("");
                  setApprovalHash(null);
                  setSwapHash(null);
                  setLastSwap(null);
                  setLastDeadline(null);
                  setTradeRecordMessage("");
                  setSavedTrade(null);
                }}
              >
                Trade Again
              </button>
            </div>
          </details>
        ) : null}
        {approvalHash ? <HashRow label="Approval" hash={approvalHash} /> : null}
        {swapHash ? <HashRow label="Swap" hash={swapHash} /> : null}
        {recordingTrade ? <p className="text-sm font-semibold text-slate-600">Recording trade...</p> : null}
        {tradeRecordMessage ? <p className="text-sm font-semibold text-slate-700">{tradeRecordMessage}</p> : null}
        {swapHash && lastSwap && tradeRecordMessage.includes("trade record failed") ? (
          <button
            type="button"
            className="w-fit rounded-md border border-line bg-white px-4 py-2 text-xs font-semibold text-ink transition hover:border-mint disabled:cursor-not-allowed disabled:opacity-60"
            onClick={retryRecordTrade}
            disabled={recordingTrade}
          >
            Retry Record
          </button>
        ) : null}
      </div>
    </section>
  );
}

function TradeMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all font-semibold text-ink">{value}</p>
    </div>
  );
}

function QuoteRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line pb-2 last:border-0 last:pb-0">
      <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      <span className="break-all text-right text-sm font-semibold text-ink">{value}</span>
    </div>
  );
}

function HashRow({ label, hash }: { label: string; hash: string }) {
  return (
    <div className="rounded-md border border-line bg-slate-50 p-4 text-sm">
      <p className="font-semibold text-ink">{label} Transaction</p>
      <a href={`https://basescan.org/tx/${hash}`} target="_blank" rel="noreferrer" className="mt-1 block break-all font-semibold text-baseBlue">
        {hash}
      </a>
    </div>
  );
}

function isUserRejected(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return message.includes("user rejected") || message.includes("rejected") || message.includes("denied");
}
