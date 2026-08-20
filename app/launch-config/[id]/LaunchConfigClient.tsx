"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isHash, type Address, type Hash } from "viem";
import { base } from "wagmi/chains";
import { useAccount, useConnect, usePublicClient, useSignMessage, useSwitchChain, useWriteContract } from "wagmi";
import { TOKEN_FACTORY_ABI, TOKEN_FACTORY_ADDRESS } from "@/lib/contracts";
import { calculateInitialSqrtPriceX96 } from "@/lib/liquidity/priceMath";
import { ERC20_TRADING_ABI, UNISWAP_V3_FACTORY_ABI, UNISWAP_V3_POOL_ABI, UNISWAP_V3_POSITION_MANAGER_ABI } from "@/lib/trading/abis";
import { UNISWAP_V3_FACTORY_ADDRESS, UNISWAP_V3_POSITION_MANAGER_ADDRESS } from "@/lib/trading/constants";
import { UNISWAP_V3_DEX, USDC_ADDRESS, WETH_ADDRESS } from "@/lib/tokenLaunchConfigValidation";
import { BASE_BUILDER_DATA_SUFFIX } from "@/lib/baseBuilderAttribution";
import { formatSupplyInput, shortAddress } from "@/lib/utils";

type RewardConfig = {
  platformPercentage?: string;
  creatorPercentage?: string;
  communityPercentage?: string;
};

type LiquidityConfig = {
  dex?: string;
  quoteToken?: string;
  feeTier?: number;
  tokenLiquidity?: string;
  quoteLiquidity?: string;
  initialPrice?: string;
  priceDirection?: "QUOTE_PER_TOKEN" | "TOKEN_PER_QUOTE";
  initialPriceQuotePerToken?: string;
  poolStatus?: string;
  poolAddress?: string | null;
  poolToken0?: string | null;
  poolToken1?: string | null;
  poolInitialized?: boolean;
  poolSqrtPriceX96?: string | null;
  poolTick?: number | null;
  poolLiquidity?: string | null;
  poolCreateTransactionHash?: string | null;
  poolInitializeTransactionHash?: string | null;
  liquidityStatus?: string;
  positionTokenId?: string;
  positionLiquidity?: string;
  positionAmount0?: string;
  positionAmount1?: string;
  liquidityTransactionHash?: string;
};

type LiquidityDraft = {
  enabled: boolean;
  quoteToken: string;
  feeTier: string;
  tokenLiquidity: string;
  quoteLiquidity: string;
  initialPrice: string;
  priceDirection: "QUOTE_PER_TOKEN" | "TOKEN_PER_QUOTE";
};

type DiscoveryPool = {
  quoteTokenAddress: string;
  feeTier: number;
  status: "FOUND" | "NOT_FOUND" | "INVALID_POOL" | "RPC_UNAVAILABLE";
  address: string | null;
  token0Address: string | null;
  token1Address: string | null;
  liquidity: string | null;
  sqrtPriceX96: string | null;
  tick: number | null;
};

type PoolReview = {
  status: "DISABLED" | "INVALID" | "LOADING" | "POOL_EXISTS" | "POOL_NOT_CREATED" | "POOL_NOT_INITIALIZED" | "INITIALIZED" | "RPC_UNAVAILABLE";
  pool: DiscoveryPool | null;
  message: string;
};

type PoolChainState = {
  status: "POOL_NOT_CREATED" | "POOL_EXISTS" | "POOL_CREATED" | "POOL_NOT_INITIALIZED" | "INITIALIZED" | "RPC_UNAVAILABLE";
  poolAddress: string | null;
  token0Address: string | null;
  token1Address: string | null;
  token0Symbol: string | null;
  token1Symbol: string | null;
  feeTier: number;
  initialized: boolean;
  sqrtPriceX96: string | null;
  tick: number | null;
  liquidity: string | null;
};

type AirdropConfig = {
  recipients?: Array<{
    address?: string;
    amount?: string;
  }>;
};

type LaunchConfig = {
  id: string;
  creatorAddress: string;
  chainId: number;
  name: string;
  symbol: string;
  totalSupply: string;
  decimals: number;
  logoUrl: string | null;
  description: string | null;
  websiteUrl: string | null;
  twitterUrl: string | null;
  telegramUrl: string | null;
  discordUrl: string | null;
  rewardsEnabled: boolean;
  liquidityEnabled: boolean;
  airdropEnabled: boolean;
  rewardsConfig: RewardConfig | null;
  liquidityConfig: LiquidityConfig | null;
  airdropConfig: AirdropConfig | null;
  status: "DRAFT" | "READY" | "CREATING" | "EXECUTED" | "FAILED" | "CANCELLED";
  tokenAddress: string | null;
  transactionHash: string | null;
  executedAt: string | null;
  createdAt: string;
  updatedAt: string;
  token: {
    address: string;
    transactionHash: string | null;
  } | null;
};

type LoadStatus = "loading" | "ready" | "not_found" | "error";
type ManualCreateStatus = "idle" | "waiting_wallet" | "submitted" | "confirming" | "success" | "rejected" | "failed";
type PoolActionStatus =
  | "idle"
  | "validating"
  | "pool_exists"
  | "creating_pool"
  | "pool_create_submitted"
  | "pool_create_confirming"
  | "pool_created"
  | "initializing"
  | "initialize_submitted"
  | "initialize_confirming"
  | "initialized"
  | "success"
  | "rejected"
  | "failed";

type LiquidityActionStatus =
  | "idle"
  | "validating"
  | "approval_required"
  | "approving_token"
  | "approving_quote"
  | "approval_confirming"
  | "approved"
  | "ready_to_add_liquidity"
  | "waiting_wallet"
  | "submitted"
  | "confirming"
  | "success"
  | "rejected"
  | "failed";

type LiquidityPreparation = {
  poolStatus: "POOL_NOT_CREATED" | "POOL_NOT_INITIALIZED" | "READY";
  poolAddress: string | null;
  mintParams: {
    token0: string;
    token1: string;
    fee: number;
    tickLower: number;
    tickUpper: number;
    amount0Desired: string;
    amount1Desired: string;
    amount0Min: string;
    amount1Min: string;
    recipient: string;
    deadline: string;
    tokenAmountDesired: string;
    quoteAmountDesired: string;
    slippageBps: string;
  } | null;
  tokenAllowance: {
    requiredAmount: string;
    currentAllowance: string | null;
    sufficient: boolean | null;
  };
  quoteAllowance: {
    requiredAmount: string;
    currentAllowance: string | null;
    sufficient: boolean | null;
  };
};

type LiquidityPosition = {
  positionTokenId: string;
  positionOwner: string;
  poolAddress: string;
  token0Address: string;
  token1Address: string;
  feeTier: number;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  amount0: string;
  amount1: string;
  transactionHash: string;
};

type LiquidityPreflight = {
  status: string;
  code: string | null;
  message: string;
  rpc: {
    status: string;
    chainId: number | null;
    latestBlock: string | null;
    latencyMs: number | null;
  };
  launchConfig: {
    status: string;
    tokenAddress: string | null;
    tokenSymbol: string | null;
    quoteTokenAddress: string | null;
    quoteTokenSymbol: string | null;
    feeTier: number | null;
    initialPrice: string | null;
    priceDirection: string | null;
    tokenLiquidity: string | null;
    quoteLiquidity: string | null;
  };
  contracts: {
    token: TokenPreflightRead | null;
    quoteToken: TokenPreflightRead | null;
    factoryCode: string;
    positionManagerCode: string;
  };
  pool: {
    status: string;
    address: string | null;
    token0: string | null;
    token1: string | null;
    feeTier: number | null;
    tickSpacing: number | null;
    initialized: boolean;
    sqrtPriceX96: string | null;
    tick: number | null;
    liquidity: string | null;
  };
  priceCheck: {
    status: string;
    expectedSqrtPriceX96: string | null;
    currentSqrtPriceX96: string | null;
    message: string;
  };
  tickRange: {
    status: string;
    tickLower: number | null;
    tickUpper: number | null;
    tickSpacing: number | null;
    message: string;
  };
  amounts: {
    status: string;
    tokenAmountDesired: string | null;
    quoteAmountDesired: string | null;
    amount0Desired: string | null;
    amount1Desired: string | null;
    amount0Min: string | null;
    amount1Min: string | null;
  };
  balances: {
    token: BalancePreflightRead | null;
    quote: BalancePreflightRead | null;
  };
  approvals: {
    token: ApprovalPreflightRead | null;
    quote: ApprovalPreflightRead | null;
  };
};

type TokenPreflightRead = {
  address: string;
  code: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: string | null;
  balance: string | null;
};

type BalancePreflightRead = {
  status: string;
  requiredAmount: string;
  currentBalance: string;
};

type ApprovalPreflightRead = {
  status: string;
  requiredAmount: string;
  currentAllowance: string;
};

export function LaunchConfigClient({ id, initialTransactionHash }: { id: string; initialTransactionHash: string }) {
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const { writeContractAsync } = useWriteContract();
  const publicClient = usePublicClient({ chainId: base.id });
  const [config, setConfig] = useState<LaunchConfig | null>(null);
  const [transactionHash, setTransactionHash] = useState(initialTransactionHash);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState("");
  const [manualCreateStatus, setManualCreateStatus] = useState<ManualCreateStatus>("idle");
  const [manualCreateMessage, setManualCreateMessage] = useState("");
  const [liquidityDraft, setLiquidityDraft] = useState<LiquidityDraft>({
    enabled: false,
    quoteToken: USDC_ADDRESS,
    feeTier: "100",
    tokenLiquidity: "",
    quoteLiquidity: "",
    initialPrice: "",
    priceDirection: "QUOTE_PER_TOKEN"
  });
  const [savingLiquidity, setSavingLiquidity] = useState(false);
  const [liquidityMessage, setLiquidityMessage] = useState("");
  const [poolReview, setPoolReview] = useState<PoolReview>({
    status: "DISABLED",
    pool: null,
    message: "Liquidity is disabled."
  });
  const [poolState, setPoolState] = useState<PoolChainState | null>(null);
  const [poolActionStatus, setPoolActionStatus] = useState<PoolActionStatus>("idle");
  const [poolActionMessage, setPoolActionMessage] = useState("");
  const [poolCreateHash, setPoolCreateHash] = useState("");
  const [poolInitializeHash, setPoolInitializeHash] = useState("");
  const [liquidityPreparation, setLiquidityPreparation] = useState<LiquidityPreparation | null>(null);
  const [liquidityPositions, setLiquidityPositions] = useState<LiquidityPosition[]>([]);
  const [liquidityStatus, setLiquidityStatus] = useState("NOT_CONFIGURED");
  const [liquidityActionStatus, setLiquidityActionStatus] = useState<LiquidityActionStatus>("idle");
  const [liquidityActionMessage, setLiquidityActionMessage] = useState("");
  const [liquidityMintHash, setLiquidityMintHash] = useState("");
  const [liquidityPreflight, setLiquidityPreflight] = useState<LiquidityPreflight | null>(null);
  const [liquidityPreflightStatus, setLiquidityPreflightStatus] = useState<"idle" | "checking" | "ready" | "blocked">("idle");
  const [liquidityPreflightMessage, setLiquidityPreflightMessage] = useState("");

  const isBaseMainnet = chainId === base.id;
  const isManualCreatePending = ["waiting_wallet", "submitted", "confirming"].includes(manualCreateStatus);
  const isPoolActionPending = [
    "validating",
    "creating_pool",
    "pool_create_submitted",
    "pool_create_confirming",
    "initializing",
    "initialize_submitted",
    "initialize_confirming"
  ].includes(poolActionStatus);
  const isLiquidityActionPending = [
    "validating",
    "approving_token",
    "approving_quote",
    "approval_confirming",
    "waiting_wallet",
    "submitted",
    "confirming"
  ].includes(liquidityActionStatus);

  useEffect(() => {
    let active = true;

    async function loadConfig() {
      if (!isConnected || !address || !isBaseMainnet) {
        setStatus("ready");
        return;
      }

      setStatus("loading");
      setError("");

      try {
        await authenticate(address, signMessageAsync);
        const response = await fetch(`/api/token-launch/config/${id}`);

        if (response.status === 404) {
          setStatus("not_found");
          return;
        }

        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "Launch configuration could not be loaded.");
        }

        const body = (await response.json()) as { config: LaunchConfig };
        if (active) {
          setConfig(body.config);
          setTransactionHash((current) => current || body.config.transactionHash || "");
          setStatus("ready");
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Launch configuration could not be loaded.");
          setStatus("error");
        }
      }
    }

    loadConfig();

    return () => {
      active = false;
    };
  }, [address, id, isBaseMainnet, isConnected, signMessageAsync]);

  useEffect(() => {
    if (!config) {
      return;
    }

    setLiquidityDraft({
      enabled: config.liquidityEnabled,
      quoteToken: config.liquidityConfig?.quoteToken?.toLowerCase() || USDC_ADDRESS,
      feeTier: String(config.liquidityConfig?.feeTier || 100),
      tokenLiquidity: config.liquidityConfig?.tokenLiquidity || "",
      quoteLiquidity: config.liquidityConfig?.quoteLiquidity || "",
      initialPrice: config.liquidityConfig?.initialPrice || "",
      priceDirection: config.liquidityConfig?.priceDirection || "QUOTE_PER_TOKEN"
    });
  }, [config]);

  useEffect(() => {
    let active = true;

    async function loadPoolReview() {
      if (!config?.tokenAddress || !liquidityDraft.enabled) {
        setPoolReview({
          status: liquidityDraft.enabled ? "INVALID" : "DISABLED",
          pool: null,
          message: liquidityDraft.enabled ? "Token address is not available yet." : "Liquidity is disabled."
        });
        return;
      }

      setPoolReview({ status: "LOADING", pool: null, message: "Checking Base Mainnet pools..." });

      try {
        const response = await fetch(`/api/market/tokens/${config.tokenAddress}/discovery`);
        const body = (await response.json().catch(() => null)) as {
          discovery?: {
            usdcPools?: DiscoveryPool[];
            wethPools?: DiscoveryPool[];
          };
          error?: string;
          code?: string;
        } | null;

        if (!response.ok || !body?.discovery) {
          throw new Error(body?.code || body?.error || "POOL_DISCOVERY_FAILED");
        }

        const pools = [...(body.discovery.usdcPools || []), ...(body.discovery.wethPools || [])];
        const selectedPool = pools.find(
          (pool) =>
            pool.quoteTokenAddress.toLowerCase() === liquidityDraft.quoteToken.toLowerCase() &&
            pool.feeTier === Number(liquidityDraft.feeTier)
        );

        if (!active) {
          return;
        }

        if (!selectedPool || selectedPool.status === "NOT_FOUND") {
          setPoolReview({ status: "POOL_NOT_CREATED", pool: selectedPool || null, message: "No pool exists for this pair and fee tier." });
        } else if (selectedPool.status === "FOUND") {
          const initialized = selectedPool.sqrtPriceX96 !== null && selectedPool.sqrtPriceX96 !== "0";
          setPoolReview({
            status: initialized ? "INITIALIZED" : "POOL_NOT_INITIALIZED",
            pool: selectedPool,
            message: initialized ? "Pool exists and is initialized on Base Mainnet." : "Pool exists but is not initialized."
          });
        } else {
          setPoolReview({ status: "RPC_UNAVAILABLE", pool: selectedPool, message: selectedPool.status });
        }
      } catch (poolError) {
        if (active) {
          setPoolReview({
            status: "RPC_UNAVAILABLE",
            pool: null,
            message: poolError instanceof Error ? poolError.message : "POOL_DISCOVERY_FAILED"
          });
        }
      }
    }

    loadPoolReview();

    return () => {
      active = false;
    };
  }, [config?.tokenAddress, liquidityDraft.enabled, liquidityDraft.feeTier, liquidityDraft.quoteToken]);

  useEffect(() => {
    let active = true;

    async function loadPoolState() {
      if (!config?.tokenAddress || !config.liquidityEnabled || !config.liquidityConfig) {
        setPoolState(null);
        return;
      }

      try {
        await authenticate(address || "", signMessageAsync);
        const response = await fetch(`/api/token-launch/config/${id}/pool`);
        const body = (await response.json().catch(() => null)) as {
          pool?: PoolChainState;
          config?: LaunchConfig;
          error?: string;
          code?: string;
        } | null;

        if (!response.ok || !body?.pool) {
          throw new Error(body?.code || body?.error || "POOL_STATUS_FAILED");
        }

        if (active) {
          setPoolState(body.pool);
          if (body.config) {
            setConfig(body.config);
          }
        }
      } catch (poolStatusError) {
        if (active) {
          setPoolActionMessage(poolStatusError instanceof Error ? poolStatusError.message : "POOL_STATUS_FAILED");
        }
      }
    }

    if (address && isBaseMainnet) {
      loadPoolState();
    }

    return () => {
      active = false;
    };
  }, [address, config?.liquidityEnabled, config?.tokenAddress, id, isBaseMainnet, signMessageAsync]);

  useEffect(() => {
    if (address && isBaseMainnet && config?.tokenAddress && config.liquidityEnabled) {
      prepareLiquidity();
      runLiquidityPreflightCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, config?.liquidityEnabled, config?.tokenAddress, config?.liquidityConfig?.poolInitialized, isBaseMainnet]);

  async function resumeVerification() {
    setVerifyMessage("");

    if (!address) {
      setVerifyMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setVerifyMessage("Please switch to Base Mainnet.");
      return;
    }

    if (!isHash(transactionHash)) {
      setVerifyMessage("transactionHash must be valid.");
      return;
    }

    setVerifying(true);

    try {
      await authenticate(address, signMessageAsync);
      const response = await fetch("/api/token-launch/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          launchConfigId: id,
          transactionHash
        })
      });
      const body = (await response.json().catch(() => null)) as {
        config?: LaunchConfig;
        token?: { address: string };
        error?: string;
        code?: string;
  } | null;

      if (!response.ok) {
        throw new Error(body?.code || body?.error || "CHAIN_VERIFICATION_FAILED");
      }

      setVerifyMessage(body?.code === "DUPLICATE_TRANSACTION" ? "Transaction already recorded." : "Launch configuration synchronized.");
      const reload = await fetch(`/api/token-launch/config/${id}`);
      if (reload.ok) {
        const reloadBody = (await reload.json()) as { config: LaunchConfig };
        setConfig(reloadBody.config);
      }
    } catch (verifyError) {
      setVerifyMessage(verifyError instanceof Error ? verifyError.message : "Verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  async function manualCreateToken() {
    setManualCreateMessage("");

    if (isManualCreatePending) {
      return;
    }

    if (!config) {
      setManualCreateMessage("Launch configuration is not loaded.");
      return;
    }

    if (!address) {
      setManualCreateMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setManualCreateMessage("Please switch to Base Mainnet.");
      return;
    }

    if (config.status === "EXECUTED") {
      setManualCreateMessage("This launch configuration is already executed.");
      return;
    }

    if (!TOKEN_FACTORY_ADDRESS) {
      setManualCreateMessage("TOKEN_FACTORY_ADDRESS is not configured.");
      return;
    }

    if (!publicClient) {
      setManualCreateMessage("RPC_UNAVAILABLE");
      return;
    }

    try {
      setManualCreateStatus("waiting_wallet");
      setManualCreateMessage("Waiting for your wallet confirmation. This is a real Base Mainnet transaction.");

      const hash = await writeContractAsync({
        address: TOKEN_FACTORY_ADDRESS as Address,
        abi: TOKEN_FACTORY_ABI,
        functionName: "createToken",
        args: [config.name, config.symbol, BigInt(config.totalSupply)],
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });

      setTransactionHash(hash);
      setManualCreateStatus("submitted");
      setManualCreateMessage("Transaction submitted. Waiting for Base Mainnet receipt.");
      setManualCreateStatus("confirming");

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        throw new Error("TRANSACTION_REVERTED");
      }

      await authenticate(address, signMessageAsync);
      const response = await fetch("/api/token-launch/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          launchConfigId: id,
          transactionHash: hash
        })
      });
      const body = (await response.json().catch(() => null)) as {
        config?: LaunchConfig;
        token?: { address: string };
        error?: string;
        code?: string;
      } | null;

      if (!response.ok || !body?.config || !body?.token) {
        throw new Error(body?.code || body?.error || "CHAIN_VERIFICATION_FAILED");
      }

      setConfig(body.config);
      setManualCreateStatus("success");
      setManualCreateMessage("Token creation verified and saved.");
    } catch (createError) {
      const message = createError instanceof Error ? createError.message : String(createError);
      const rejected =
        message.toLowerCase().includes("user rejected") ||
        message.toLowerCase().includes("user denied") ||
        message.toLowerCase().includes("rejected the request") ||
        message.includes("4001");

      setManualCreateStatus(rejected ? "rejected" : "failed");
      setManualCreateMessage(rejected ? "USER_REJECTED" : message);
    }
  }

  function updateLiquidityDraft(field: keyof LiquidityDraft, value: string | boolean) {
    setLiquidityDraft((current) => ({ ...current, [field]: value }));
  }

  async function saveLiquidityConfiguration() {
    setLiquidityMessage("");

    if (!address) {
      setLiquidityMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setLiquidityMessage("Please switch to Base Mainnet.");
      return;
    }

    setSavingLiquidity(true);

    try {
      await authenticate(address, signMessageAsync);
      const response = await fetch(`/api/token-launch/config/${id}/liquidity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          liquidityEnabled: liquidityDraft.enabled,
          liquidityConfig: liquidityDraft.enabled
            ? {
                quoteToken: liquidityDraft.quoteToken,
                dex: UNISWAP_V3_DEX,
                feeTier: Number(liquidityDraft.feeTier),
                tokenLiquidity: liquidityDraft.tokenLiquidity,
                quoteLiquidity: liquidityDraft.quoteLiquidity,
                initialPrice: liquidityDraft.initialPrice,
                priceDirection: liquidityDraft.priceDirection
              }
            : null
        })
      });
      const body = (await response.json().catch(() => null)) as {
        config?: LaunchConfig;
        error?: string;
      } | null;

      if (!response.ok || !body?.config) {
        throw new Error(body?.error || "Liquidity configuration could not be saved.");
      }

      setConfig(body.config);
      setLiquidityMessage("Liquidity configuration saved. No Base Mainnet transaction was sent.");
    } catch (saveError) {
      setLiquidityMessage(saveError instanceof Error ? saveError.message : "Liquidity configuration could not be saved.");
    } finally {
      setSavingLiquidity(false);
    }
  }

  async function reloadPoolState() {
    if (!address) {
      throw new Error("Please connect your wallet.");
    }

    await authenticate(address, signMessageAsync);
    const response = await fetch(`/api/token-launch/config/${id}/pool`);
    const body = (await response.json().catch(() => null)) as {
      pool?: PoolChainState;
      config?: LaunchConfig;
      error?: string;
      code?: string;
    } | null;

    if (!response.ok || !body?.pool) {
      throw new Error(body?.code || body?.error || "POOL_STATUS_FAILED");
    }

    setPoolState(body.pool);
    if (body.config) {
      setConfig(body.config);
    }

    return body.pool;
  }

  async function verifyPoolTransaction(kind: "create" | "initialize", hash: Hash) {
    if (!address) {
      throw new Error("Please connect your wallet.");
    }

    await authenticate(address, signMessageAsync);
    const response = await fetch(`/api/token-launch/config/${id}/pool/${kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionHash: hash })
    });
    const body = (await response.json().catch(() => null)) as {
      pool?: PoolChainState;
      config?: LaunchConfig;
      error?: string;
      code?: string;
    } | null;

    if (!response.ok || !body?.pool) {
      throw new Error(body?.code || body?.error || "POOL_VERIFICATION_FAILED");
    }

    setPoolState(body.pool);
    if (body.config) {
      setConfig(body.config);
    }

    return body.pool;
  }

  async function createPool() {
    setPoolActionMessage("");

    if (isPoolActionPending) {
      return;
    }

    if (!config?.tokenAddress || !config.liquidityConfig?.quoteToken || !config.liquidityConfig.feeTier) {
      setPoolActionMessage("Liquidity configuration and token address are required.");
      return;
    }

    if (!address) {
      setPoolActionMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setPoolActionMessage("Please switch to Base Mainnet.");
      return;
    }

    if (!publicClient) {
      setPoolActionMessage("RPC_UNAVAILABLE");
      return;
    }

    try {
      setPoolActionStatus("validating");
      const latestState = await reloadPoolState();
      if (latestState.poolAddress) {
        setPoolActionStatus(latestState.initialized ? "initialized" : "pool_exists");
        setPoolActionMessage(latestState.initialized ? "Pool already exists and is initialized." : "Pool already exists. Initialize it next.");
        return;
      }

      setPoolActionStatus("creating_pool");
      setPoolActionMessage("Waiting for your wallet confirmation. This sends a real Base Mainnet createPool transaction.");
      const hash = await writeContractAsync({
        address: UNISWAP_V3_FACTORY_ADDRESS,
        abi: UNISWAP_V3_FACTORY_ABI,
        functionName: "createPool",
        args: [config.tokenAddress as Address, config.liquidityConfig.quoteToken as Address, config.liquidityConfig.feeTier],
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });
      setPoolCreateHash(hash);
      setPoolActionStatus("pool_create_submitted");
      setPoolActionMessage("Pool creation submitted. Waiting for Base Mainnet receipt.");
      setPoolActionStatus("pool_create_confirming");

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        throw new Error("TRANSACTION_REVERTED");
      }

      const verified = await verifyPoolTransaction("create", hash);
      setPoolActionStatus(verified.initialized ? "initialized" : "pool_created");
      setPoolActionMessage(verified.initialized ? "Pool already initialized." : "Pool created and verified. Initialize it next.");
    } catch (poolError) {
      const message = normalizeWalletError(poolError);
      setPoolActionStatus(message === "USER_REJECTED" ? "rejected" : "failed");
      setPoolActionMessage(message);
    }
  }

  async function initializePool() {
    setPoolActionMessage("");

    if (isPoolActionPending) {
      return;
    }

    if (!config?.tokenAddress || !config.liquidityConfig?.quoteToken || !config.liquidityConfig.feeTier || !config.liquidityConfig.initialPrice || !config.liquidityConfig.priceDirection) {
      setPoolActionMessage("Liquidity configuration and token address are required.");
      return;
    }

    if (!address) {
      setPoolActionMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setPoolActionMessage("Please switch to Base Mainnet.");
      return;
    }

    if (!publicClient) {
      setPoolActionMessage("RPC_UNAVAILABLE");
      return;
    }

    try {
      setPoolActionStatus("validating");
      const latestState = await reloadPoolState();
      if (!latestState.poolAddress) {
        setPoolActionMessage("Pool does not exist yet.");
        setPoolActionStatus("failed");
        return;
      }

      if (latestState.initialized) {
        setPoolActionStatus("initialized");
        setPoolActionMessage("Pool is already initialized.");
        return;
      }

      const sqrtPrice = calculateInitialSqrtPriceX96({
        tokenAddress: config.tokenAddress,
        quoteTokenAddress: config.liquidityConfig.quoteToken,
        tokenDecimals: config.decimals,
        quoteTokenDecimals: config.liquidityConfig.quoteToken.toLowerCase() === USDC_ADDRESS ? 6 : 18,
        initialPrice: config.liquidityConfig.initialPrice,
        priceDirection: config.liquidityConfig.priceDirection
      }).sqrtPriceX96;

      setPoolActionStatus("initializing");
      setPoolActionMessage("Waiting for your wallet confirmation. This sends a real Base Mainnet initialize transaction.");
      const hash = await writeContractAsync({
        address: latestState.poolAddress as Address,
        abi: UNISWAP_V3_POOL_ABI,
        functionName: "initialize",
        args: [BigInt(sqrtPrice)],
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });
      setPoolInitializeHash(hash);
      setPoolActionStatus("initialize_submitted");
      setPoolActionMessage("Pool initialization submitted. Waiting for Base Mainnet receipt.");
      setPoolActionStatus("initialize_confirming");

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        throw new Error("TRANSACTION_REVERTED");
      }

      await verifyPoolTransaction("initialize", hash);
      setPoolActionStatus("success");
      setPoolActionMessage("Pool initialized and verified. V2-23 stops here; no liquidity was added.");
    } catch (poolError) {
      const message = normalizeWalletError(poolError);
      setPoolActionStatus(message === "USER_REJECTED" ? "rejected" : "failed");
      setPoolActionMessage(message);
    }
  }

  async function prepareLiquidity() {
    setLiquidityActionMessage("");

    if (!address) {
      setLiquidityActionMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setLiquidityActionMessage("Please switch to Base Mainnet.");
      return;
    }

    try {
      await authenticate(address, signMessageAsync);
      const response = await fetch(`/api/token-launch/config/${id}/liquidity-position`);
      const body = (await response.json().catch(() => null)) as {
        preparation?: LiquidityPreparation;
        liquidityStatus?: string;
        positions?: LiquidityPosition[];
        error?: string;
        code?: string;
      } | null;

      if (!response.ok || !body?.preparation) {
        throw new Error(body?.code || body?.error || "LIQUIDITY_PREPARATION_FAILED");
      }

      setLiquidityPreparation(body.preparation);
      setLiquidityPositions(body.positions || []);
      setLiquidityStatus(body.liquidityStatus || "NOT_CONFIGURED");
      setLiquidityActionStatus(
        body.liquidityStatus === "APPROVAL_REQUIRED"
          ? "approval_required"
          : body.liquidityStatus === "READY"
            ? "ready_to_add_liquidity"
            : body.liquidityStatus === "MINT_READY"
            ? "ready_to_add_liquidity"
            : body.liquidityStatus === "ACTIVE"
              ? "success"
            : "idle"
      );
    } catch (prepareError) {
      setLiquidityActionStatus("failed");
      setLiquidityActionMessage(normalizeWalletError(prepareError));
    }
  }

  async function runLiquidityPreflightCheck() {
    setLiquidityPreflightMessage("");

    if (!address) {
      setLiquidityPreflightStatus("blocked");
      setLiquidityPreflightMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setLiquidityPreflightStatus("blocked");
      setLiquidityPreflightMessage("Please switch to Base Mainnet.");
      return;
    }

    try {
      setLiquidityPreflightStatus("checking");
      await authenticate(address, signMessageAsync);
      const response = await fetch(`/api/token-launch/config/${id}/liquidity-preflight`);
      const body = (await response.json().catch(() => null)) as {
        preflight?: LiquidityPreflight;
        error?: string;
        code?: string;
      } | null;

      if (!response.ok || !body?.preflight) {
        throw new Error(body?.code || body?.error || "LIQUIDITY_PREFLIGHT_FAILED");
      }

      setLiquidityPreflight(body.preflight);
      setLiquidityPreflightStatus(body.preflight.status === "BLOCKED" ? "blocked" : "ready");
      setLiquidityPreflightMessage(body.preflight.message);
    } catch (preflightError) {
      setLiquidityPreflightStatus("blocked");
      setLiquidityPreflightMessage(normalizeWalletError(preflightError));
    }
  }

  async function approveLiquidityToken(kind: "token" | "quote") {
    if (isLiquidityActionPending || !liquidityPreparation?.mintParams || !config?.tokenAddress || !config.liquidityConfig?.quoteToken || !publicClient) {
      return;
    }

    const tokenAddress = kind === "token" ? config.tokenAddress : config.liquidityConfig.quoteToken;
    const requiredAmount = kind === "token"
      ? liquidityPreparation.tokenAllowance.requiredAmount
      : liquidityPreparation.quoteAllowance.requiredAmount;

    try {
      setLiquidityActionStatus(kind === "token" ? "approving_token" : "approving_quote");
      setLiquidityActionMessage(`Waiting for your wallet confirmation. This approves only the required ${kind} amount.`);
      const hash = await writeContractAsync({
        address: tokenAddress as Address,
        abi: ERC20_TRADING_ABI,
        functionName: "approve",
        args: [UNISWAP_V3_POSITION_MANAGER_ADDRESS, BigInt(requiredAmount)],
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });
      setLiquidityActionStatus("approval_confirming");
      setLiquidityActionMessage("Approval submitted. Waiting for receipt.");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        throw new Error("TRANSACTION_REVERTED");
      }

      setLiquidityActionStatus("approved");
      await prepareLiquidity();
      setLiquidityActionMessage("Approval confirmed. No infinite allowance was used.");
    } catch (approvalError) {
      const message = normalizeWalletError(approvalError);
      setLiquidityActionStatus(message === "USER_REJECTED" ? "rejected" : "failed");
      setLiquidityActionMessage(message);
    }
  }

  async function addLiquidity() {
    if (isLiquidityActionPending || !liquidityPreparation?.mintParams || !publicClient) {
      return;
    }

    if (!address) {
      setLiquidityActionMessage("Please connect your wallet.");
      return;
    }

    if (!isBaseMainnet) {
      setLiquidityActionMessage("Please switch to Base Mainnet.");
      return;
    }

    if (liquidityStatus !== "MINT_READY") {
      setLiquidityActionStatus("approval_required");
      setLiquidityActionMessage("Token and quote approvals must be sufficient before adding liquidity.");
      return;
    }

    const params = liquidityPreparation.mintParams;

    try {
      setLiquidityActionStatus("waiting_wallet");
      setLiquidityActionMessage("Waiting for your wallet confirmation. This sends a real Base Mainnet liquidity mint transaction.");
      const hash = await writeContractAsync({
        address: UNISWAP_V3_POSITION_MANAGER_ADDRESS,
        abi: UNISWAP_V3_POSITION_MANAGER_ABI,
        functionName: "mint",
        args: [
          {
            token0: params.token0 as Address,
            token1: params.token1 as Address,
            fee: params.fee,
            tickLower: params.tickLower,
            tickUpper: params.tickUpper,
            amount0Desired: BigInt(params.amount0Desired),
            amount1Desired: BigInt(params.amount1Desired),
            amount0Min: BigInt(params.amount0Min),
            amount1Min: BigInt(params.amount1Min),
            recipient: address,
            deadline: BigInt(params.deadline)
          }
        ],
        chainId: base.id,
        dataSuffix: BASE_BUILDER_DATA_SUFFIX
      });
      setLiquidityMintHash(hash);
      setLiquidityActionStatus("submitted");
      setLiquidityActionMessage("Liquidity mint submitted. Waiting for Base Mainnet receipt.");
      setLiquidityActionStatus("confirming");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        throw new Error("TRANSACTION_REVERTED");
      }

      await recoverLiquidity(hash);
      setLiquidityActionStatus("success");
      setLiquidityStatus("ACTIVE");
      setLiquidityActionMessage("Liquidity position verified and saved.");
    } catch (mintError) {
      const message = normalizeWalletError(mintError);
      setLiquidityActionStatus(message === "USER_REJECTED" ? "rejected" : "failed");
      setLiquidityActionMessage(message);
    }
  }

  async function recoverLiquidity(hashInput: Hash) {
    if (!address) {
      throw new Error("Please connect your wallet.");
    }

    await authenticate(address, signMessageAsync);
    const response = await fetch(`/api/token-launch/config/${id}/liquidity-position`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionHash: hashInput })
    });
    const body = (await response.json().catch(() => null)) as {
      position?: LiquidityPosition;
      error?: string;
      code?: string;
    } | null;

    if (!response.ok || !body?.position) {
      throw new Error(body?.code || body?.error || "LIQUIDITY_VERIFICATION_FAILED");
    }

    setLiquidityPositions((current) => [body.position as LiquidityPosition, ...current.filter((item) => item.transactionHash !== body.position?.transactionHash)].slice(0, 5));
    setLiquidityStatus("ACTIVE");
    return body.position;
  }

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-8">
      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-baseBlue">Base Mainnet Launch Console</p>
            <h1 className="mt-2 text-3xl font-semibold text-ink">Launch Configuration</h1>
          </div>
          <Link
            href="/launch-config"
            className="inline-flex rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue"
          >
            Back to Launches
          </Link>
        </div>
      </div>

      {!isConnected ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">Please connect your wallet</h2>
          <button
            type="button"
            className="mt-6 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            disabled={isConnecting}
            onClick={() => connect({ connector: connectors[0] })}
          >
            {isConnecting ? "Connecting" : "Connect Wallet"}
          </button>
        </section>
      ) : !isBaseMainnet ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-ink">Wrong Network</h2>
          <p className="mt-3 text-sm text-slate-600">Please switch to Base Mainnet.</p>
          <button
            type="button"
            className="mt-6 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            disabled={isSwitching}
            onClick={() => switchChain({ chainId: base.id })}
          >
            {isSwitching ? "Switching" : "Switch Network"}
          </button>
        </section>
      ) : status === "loading" ? (
        <StateCard message="Loading launch configuration..." />
      ) : status === "not_found" ? (
        <StateCard message="Launch configuration not found." />
      ) : status === "error" ? (
        <StateCard message={error || "Launch configuration could not be loaded."} />
      ) : config ? (
        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px] xl:items-start">
          <div className="space-y-5">
          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold text-ink">Execution Status</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">{getStatusCopy(config)}</p>
              </div>
              <StatusPill status={config.status} />
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Info label="Token Address" value={config.tokenAddress || config.token?.address || "N/A"} />
              <Info label="Transaction Hash" value={config.transactionHash || "N/A"} />
              <Info label="Executed At" value={config.executedAt ? new Date(config.executedAt).toLocaleString() : "N/A"} />
              <Info label="Updated At" value={new Date(config.updatedAt).toLocaleString()} />
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              {config.tokenAddress ? (
                <Link
                  href={`/tokens/${config.tokenAddress}`}
                  className="rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  View Token
                </Link>
              ) : null}
              {config.transactionHash ? (
                <a
                  href={`https://basescan.org/tx/${config.transactionHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
                >
                  BaseScan
                </a>
              ) : null}
            </div>
          </section>

          {config.status !== "EXECUTED" ? (
            <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
              <h2 className="text-xl font-semibold text-ink">Manual Create Token</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                This sends one real Base Mainnet createToken transaction only after you click the button and confirm in
                your wallet. There is no automatic retry.
              </p>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <Info label="Name" value={config.name} />
                <Info label="Symbol" value={config.symbol} />
                <Info label="Total Supply" value={formatSupplyInput(config.totalSupply)} />
                <Info label="Creator Wallet" value={address || "Not connected"} />
                <Info label="Chain" value={isBaseMainnet ? "Base Mainnet" : "Wrong network"} />
                <Info label="Factory Address" value={TOKEN_FACTORY_ADDRESS || "Not configured"} />
              </div>
              <button
                type="button"
                className="mt-5 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isManualCreatePending || !isConnected || !isBaseMainnet || !TOKEN_FACTORY_ADDRESS}
                onClick={manualCreateToken}
              >
                {isManualCreatePending ? "Waiting for Confirmation" : "Create Token"}
              </button>
              {manualCreateMessage ? (
                <p className="mt-4 break-all text-sm font-semibold text-slate-700">{manualCreateMessage}</p>
              ) : null}
              {transactionHash ? (
                <a
                  href={`https://basescan.org/tx/${transactionHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 block break-all text-sm font-semibold text-baseBlue"
                >
                  {transactionHash}
                </a>
              ) : null}
            </section>
          ) : null}

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold text-ink">Basic Information</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <Info label="Name" value={config.name} />
              <Info label="Symbol" value={config.symbol} />
              <Info label="Total Supply" value={formatSupplyInput(config.totalSupply)} />
              <Info label="Creator" value={shortAddress(config.creatorAddress)} />
              <Info label="Chain ID" value={String(config.chainId)} />
              <Info label="Created At" value={new Date(config.createdAt).toLocaleString()} />
            </div>
            <Info className="mt-4" label="Description" value={config.description || "N/A"} />
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold text-ink">Token Settings</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Info label="Decimals" value={String(config.decimals)} />
              <Info label="Logo URL" value={config.logoUrl || "N/A"} />
              <Info label="Website" value={config.websiteUrl || "N/A"} />
              <Info label="Twitter" value={config.twitterUrl || "N/A"} />
              <Info label="Telegram" value={config.telegramUrl || "N/A"} />
              <Info label="Discord" value={config.discordUrl || "N/A"} />
            </div>
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold text-ink">Rewards</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Info label="Enabled" value={config.rewardsEnabled ? "Yes" : "No"} />
              <Info label="Platform %" value={config.rewardsConfig?.platformPercentage || "0"} />
              <Info label="Creator %" value={config.rewardsConfig?.creatorPercentage || "0"} />
              <Info label="Community %" value={config.rewardsConfig?.communityPercentage || "0"} />
              <Info label="Reward Allocation" value={calculateRewards(config).toString()} />
            </div>
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold text-ink">Liquidity Pool</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Info label="Enabled" value={config.liquidityEnabled ? "Yes" : "No"} />
              <Info label="DEX" value={config.liquidityConfig?.dex || "N/A"} />
              <Info label="Pair Token" value={config.liquidityConfig?.quoteToken || "N/A"} />
              <Info label="Fee Tier" value={config.liquidityConfig?.feeTier ? String(config.liquidityConfig.feeTier) : "N/A"} />
              <Info label="Initial Price" value={config.liquidityConfig?.initialPrice || "N/A"} />
              <Info label="Price Direction" value={getPriceDirectionLabel(config.liquidityConfig?.priceDirection)} />
              <Info label="Quote Per Token" value={config.liquidityConfig?.initialPriceQuotePerToken || "N/A"} />
              <Info label="Token Liquidity" value={config.liquidityConfig?.tokenLiquidity || "0"} />
              <Info label="Quote Liquidity" value={config.liquidityConfig?.quoteLiquidity || "0"} />
            </div>

            <div className="mt-6 rounded-md border border-line bg-slate-50 p-4">
              <h3 className="text-sm font-semibold text-ink">Liquidity Configuration</h3>
              <label className="mt-4 inline-flex items-center gap-3 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-line text-baseBlue"
                  checked={liquidityDraft.enabled}
                  onChange={(event) => updateLiquidityDraft("enabled", event.target.checked)}
                />
                Enable Liquidity Configuration
              </label>

              {liquidityDraft.enabled ? (
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-semibold text-ink">Quote Token</span>
                    <select
                      className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                      value={liquidityDraft.quoteToken}
                      onChange={(event) => updateLiquidityDraft("quoteToken", event.target.value)}
                    >
                      <option value={USDC_ADDRESS}>USDC</option>
                      <option value={WETH_ADDRESS}>WETH</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-ink">Fee Tier</span>
                    <select
                      className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                      value={liquidityDraft.feeTier}
                      onChange={(event) => updateLiquidityDraft("feeTier", event.target.value)}
                    >
                      <option value="100">0.01%</option>
                      <option value="500">0.05%</option>
                      <option value="3000">0.30%</option>
                      <option value="10000">1%</option>
                    </select>
                  </label>
                  <EditableInfo
                    label="Initial Price"
                    value={liquidityDraft.initialPrice}
                    onChange={(value) => updateLiquidityDraft("initialPrice", value)}
                    placeholder="0.01"
                  />
                  <label className="block">
                    <span className="text-sm font-semibold text-ink">Price Direction</span>
                    <select
                      className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                      value={liquidityDraft.priceDirection}
                      onChange={(event) =>
                        updateLiquidityDraft("priceDirection", event.target.value as LiquidityDraft["priceDirection"])
                      }
                    >
                      <option value="QUOTE_PER_TOKEN">1 Token = X Quote</option>
                      <option value="TOKEN_PER_QUOTE">X Token = 1 Quote</option>
                    </select>
                  </label>
                  <EditableInfo
                    label="Token Liquidity Amount"
                    value={liquidityDraft.tokenLiquidity}
                    onChange={(value) => updateLiquidityDraft("tokenLiquidity", value)}
                    placeholder="10000"
                  />
                  <EditableInfo
                    label="Quote Liquidity Amount"
                    value={liquidityDraft.quoteLiquidity}
                    onChange={(value) => updateLiquidityDraft("quoteLiquidity", value)}
                    placeholder="100"
                  />
                </div>
              ) : null}

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <Info label="Token" value={`${config.name} (${config.symbol})`} />
                <Info label="Chain" value="Base Mainnet" />
                <Info label="Pool Status" value={poolReview.status} />
                <Info label="Pool Address" value={poolReview.pool?.address || "N/A"} />
                <Info label="Pool Token0" value={poolReview.pool?.token0Address || "N/A"} />
                <Info label="Pool Token1" value={poolReview.pool?.token1Address || "N/A"} />
                <Info label="Pool Liquidity" value={poolReview.pool?.liquidity || "N/A"} />
                <Info label="Validation Result" value={poolReview.message} />
              </div>

              <button
                type="button"
                className="mt-5 rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:opacity-60"
                disabled={savingLiquidity}
                onClick={saveLiquidityConfiguration}
              >
                {savingLiquidity ? "Saving Liquidity" : "Save Liquidity Configuration"}
              </button>
              {liquidityMessage ? (
                <p className="mt-4 break-all text-sm font-semibold text-slate-700">{liquidityMessage}</p>
              ) : null}
              <p className="mt-4 text-sm text-slate-600">
                This only saves LaunchConfig liquidity settings and checks existing Base Mainnet pools. It does not create a
                pool, approve tokens, add liquidity, or send a wallet transaction.
              </p>
            </div>

            <div className="mt-6 rounded-md border border-line bg-white p-4">
              <h3 className="text-sm font-semibold text-ink">Pool Creation</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Create Pool and Initialize Pool are real Base Mainnet wallet transactions and consume ETH gas. This stage
                does not approve tokens, add liquidity, mint positions, swap, or airdrop.
              </p>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <Info label="Token" value={config.tokenAddress || "N/A"} />
                <Info label="Quote Token" value={config.liquidityConfig?.quoteToken || "N/A"} />
                <Info label="Fee Tier" value={config.liquidityConfig?.feeTier ? String(config.liquidityConfig.feeTier) : "N/A"} />
                <Info label="Initial Price" value={config.liquidityConfig?.initialPrice || "N/A"} />
                <Info label="Price Direction" value={getPriceDirectionLabel(config.liquidityConfig?.priceDirection)} />
                <Info label="Pool Status" value={poolState?.status || config.liquidityConfig?.poolStatus || poolReview.status} />
                <Info label="Pool Address" value={poolState?.poolAddress || config.liquidityConfig?.poolAddress || "N/A"} />
                <Info label="Token0" value={poolState?.token0Address || config.liquidityConfig?.poolToken0 || "N/A"} />
                <Info label="Token1" value={poolState?.token1Address || config.liquidityConfig?.poolToken1 || "N/A"} />
                <Info label="Initialized" value={poolState?.initialized || config.liquidityConfig?.poolInitialized ? "Yes" : "No"} />
                <Info label="sqrtPriceX96" value={poolState?.sqrtPriceX96 || config.liquidityConfig?.poolSqrtPriceX96 || "N/A"} />
                <Info label="Tick" value={poolState?.tick !== null && poolState?.tick !== undefined ? String(poolState.tick) : config.liquidityConfig?.poolTick !== null && config.liquidityConfig?.poolTick !== undefined ? String(config.liquidityConfig.poolTick) : "N/A"} />
                <Info label="Liquidity" value={poolState?.liquidity || config.liquidityConfig?.poolLiquidity || "N/A"} />
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  className="rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isPoolActionPending || !config.tokenAddress || Boolean(poolState?.poolAddress || config.liquidityConfig?.poolAddress)}
                  onClick={createPool}
                >
                  {isPoolActionPending && poolActionStatus.includes("pool_create") ? "Creating Pool" : "Create Pool"}
                </button>
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={
                    isPoolActionPending ||
                    !Boolean(poolState?.poolAddress || config.liquidityConfig?.poolAddress) ||
                    Boolean(poolState?.initialized || config.liquidityConfig?.poolInitialized)
                  }
                  onClick={initializePool}
                >
                  {isPoolActionPending && poolActionStatus.includes("initialize") ? "Initializing Pool" : "Initialize Pool"}
                </button>
                {(poolState?.poolAddress || config.liquidityConfig?.poolAddress) ? (
                  <a
                    href={`https://basescan.org/address/${poolState?.poolAddress || config.liquidityConfig?.poolAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue"
                  >
                    View Pool
                  </a>
                ) : null}
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <EditableInfo
                  label="Create Pool Transaction Hash"
                  value={poolCreateHash}
                  onChange={setPoolCreateHash}
                  placeholder="0x..."
                />
                <EditableInfo
                  label="Initialize Transaction Hash"
                  value={poolInitializeHash}
                  onChange={setPoolInitializeHash}
                  placeholder="0x..."
                />
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:opacity-60"
                  disabled={!isHash(poolCreateHash) || isPoolActionPending}
                  onClick={() => verifyPoolTransaction("create", poolCreateHash as Hash).then(() => setPoolActionMessage("Pool creation transaction recovered.")).catch((poolError) => setPoolActionMessage(normalizeWalletError(poolError)))}
                >
                  Recover Create
                </button>
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:opacity-60"
                  disabled={!isHash(poolInitializeHash) || isPoolActionPending}
                  onClick={() => verifyPoolTransaction("initialize", poolInitializeHash as Hash).then(() => setPoolActionMessage("Pool initialization transaction recovered.")).catch((poolError) => setPoolActionMessage(normalizeWalletError(poolError)))}
                >
                  Recover Initialize
                </button>
              </div>
              {poolActionMessage ? (
                <p className="mt-4 break-all text-sm font-semibold text-slate-700">{poolActionMessage}</p>
              ) : null}
              <Info className="mt-4" label="Action Status" value={poolActionStatus} />
            </div>

            <div className="mt-6 rounded-md border border-line bg-white p-4">
              <h3 className="text-sm font-semibold text-ink">Liquidity Preflight Check</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                V2-26 performs read-only checks for RPC, contracts, pool state, balances, tick range, price, and approvals.
              </p>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <Info label="Preflight Status" value={liquidityPreflight?.status || liquidityPreflightStatus.toUpperCase()} />
                <Info label="Preflight Message" value={liquidityPreflightMessage || liquidityPreflight?.message || "N/A"} />
                <Info label="RPC" value={liquidityPreflight?.rpc.status || "N/A"} />
                <Info label="Chain ID" value={liquidityPreflight?.rpc.chainId ? String(liquidityPreflight.rpc.chainId) : "N/A"} />
                <Info label="Latest Block" value={liquidityPreflight?.rpc.latestBlock || "N/A"} />
                <Info label="RPC Latency" value={liquidityPreflight?.rpc.latencyMs !== null && liquidityPreflight?.rpc.latencyMs !== undefined ? `${liquidityPreflight.rpc.latencyMs} ms` : "N/A"} />
                <Info label="Token Contract" value={liquidityPreflight?.contracts.token?.code || "N/A"} />
                <Info label="Quote Contract" value={liquidityPreflight?.contracts.quoteToken?.code || "N/A"} />
                <Info label="Uniswap Factory Code" value={liquidityPreflight?.contracts.factoryCode || "N/A"} />
                <Info label="Position Manager Code" value={liquidityPreflight?.contracts.positionManagerCode || "N/A"} />
                <Info label="Token Balance" value={formatPreflightBalance(liquidityPreflight?.balances.token)} />
                <Info label="Quote Balance" value={formatPreflightBalance(liquidityPreflight?.balances.quote)} />
                <Info label="Pool Status" value={liquidityPreflight?.pool.status || "N/A"} />
                <Info label="Pool Address" value={liquidityPreflight?.pool.address || "N/A"} />
                <Info label="Initialization" value={liquidityPreflight ? (liquidityPreflight.pool.initialized ? "POOL_INITIALIZED" : "POOL_NOT_INITIALIZED") : "N/A"} />
                <Info label="Current sqrtPriceX96" value={liquidityPreflight?.pool.sqrtPriceX96 || "N/A"} />
                <Info label="Expected sqrtPriceX96" value={liquidityPreflight?.priceCheck.expectedSqrtPriceX96 || "N/A"} />
                <Info label="Current Tick" value={liquidityPreflight?.pool.tick !== null && liquidityPreflight?.pool.tick !== undefined ? String(liquidityPreflight.pool.tick) : "N/A"} />
                <Info label="Tick Spacing" value={liquidityPreflight?.pool.tickSpacing !== null && liquidityPreflight?.pool.tickSpacing !== undefined ? String(liquidityPreflight.pool.tickSpacing) : "N/A"} />
                <Info label="Pool Liquidity" value={liquidityPreflight?.pool.liquidity || "N/A"} />
                <Info label="Price Check" value={`${liquidityPreflight?.priceCheck.status || "N/A"}: ${liquidityPreflight?.priceCheck.message || "N/A"}`} />
                <Info label="Tick Range" value={liquidityPreflight?.tickRange.tickLower !== null && liquidityPreflight?.tickRange.tickUpper !== null && liquidityPreflight?.tickRange.tickLower !== undefined && liquidityPreflight?.tickRange.tickUpper !== undefined ? `${liquidityPreflight.tickRange.tickLower} / ${liquidityPreflight.tickRange.tickUpper}` : "N/A"} />
                <Info label="Token Amount" value={liquidityPreflight?.amounts.tokenAmountDesired || "N/A"} />
                <Info label="Quote Amount" value={liquidityPreflight?.amounts.quoteAmountDesired || "N/A"} />
                <Info label="Token Approval" value={formatPreflightApproval(liquidityPreflight?.approvals.token)} />
                <Info label="Quote Approval" value={formatPreflightApproval(liquidityPreflight?.approvals.quote)} />
              </div>

              <button
                type="button"
                className="mt-5 rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-60"
                disabled={liquidityPreflightStatus === "checking"}
                onClick={runLiquidityPreflightCheck}
              >
                {liquidityPreflightStatus === "checking" ? "Checking Preflight" : "Refresh Preflight"}
              </button>
            </div>

            <div className="mt-6 rounded-md border border-line bg-white p-4">
              <h3 className="text-sm font-semibold text-ink">Liquidity Status</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Adding liquidity mints a Uniswap V3 Position NFT through your wallet. Approvals use only the configured
                amounts, never MaxUint256. This stage does not swap, airdrop, or use a server signer.
              </p>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <Info label="Liquidity Status" value={liquidityStatus} />
                <Info label="Pool" value={liquidityPreparation?.poolAddress || poolState?.poolAddress || "N/A"} />
                <Info label="Pool Status" value={liquidityPreparation?.poolStatus || poolState?.status || "N/A"} />
                <Info label="Tick Range" value={liquidityPreparation?.mintParams ? `${liquidityPreparation.mintParams.tickLower} / ${liquidityPreparation.mintParams.tickUpper}` : "N/A"} />
                <Info label="Token Amount" value={liquidityPreparation?.mintParams?.tokenAmountDesired || "N/A"} />
                <Info label="Quote Amount" value={liquidityPreparation?.mintParams?.quoteAmountDesired || "N/A"} />
                <Info label="Amount0 Desired" value={liquidityPreparation?.mintParams?.amount0Desired || "N/A"} />
                <Info label="Amount1 Desired" value={liquidityPreparation?.mintParams?.amount1Desired || "N/A"} />
                <Info label="Amount0 Min" value={liquidityPreparation?.mintParams?.amount0Min || "N/A"} />
                <Info label="Amount1 Min" value={liquidityPreparation?.mintParams?.amount1Min || "N/A"} />
                <Info label="Position ID" value={config.liquidityConfig?.positionTokenId || liquidityPositions[0]?.positionTokenId || "N/A"} />
                <Info label="Position Liquidity" value={config.liquidityConfig?.positionLiquidity || liquidityPositions[0]?.liquidity || "N/A"} />
                <Info label="Liquidity Transaction Hash" value={config.liquidityConfig?.liquidityTransactionHash || liquidityPositions[0]?.transactionHash || "N/A"} />
                <Info label="Position Status" value={liquidityStatus === "ACTIVE" ? "ACTIVE" : liquidityStatus || "Not Created"} />
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <Info
                  label="Token Approval"
                  value={formatAllowanceStatus(liquidityPreparation?.tokenAllowance.sufficient)}
                />
                <Info
                  label="Quote Approval"
                  value={formatAllowanceStatus(liquidityPreparation?.quoteAllowance.sufficient)}
                />
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isLiquidityActionPending}
                  onClick={prepareLiquidity}
                >
                  Refresh Liquidity Status
                </button>
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isLiquidityActionPending || liquidityPreparation?.tokenAllowance.sufficient !== false}
                  onClick={() => approveLiquidityToken("token")}
                >
                  Approve Token
                </button>
                <button
                  type="button"
                  className="rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isLiquidityActionPending || liquidityPreparation?.quoteAllowance.sufficient !== false}
                  onClick={() => approveLiquidityToken("quote")}
                >
                  Approve Quote
                </button>
                <button
                  type="button"
                  className="rounded-md bg-baseBlue px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isLiquidityActionPending || liquidityStatus !== "MINT_READY" || !liquidityPreparation?.mintParams}
                  onClick={addLiquidity}
                >
                  {isLiquidityActionPending && ["waiting_wallet", "submitted", "confirming"].includes(liquidityActionStatus)
                    ? "Adding Liquidity"
                    : "Add Liquidity"}
                </button>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-[1fr_auto]">
                <EditableInfo
                  label="Liquidity Mint Transaction Hash"
                  value={liquidityMintHash}
                  onChange={setLiquidityMintHash}
                  placeholder="0x..."
                />
                <button
                  type="button"
                  className="self-end rounded-md border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:border-baseBlue disabled:opacity-60"
                  disabled={!isHash(liquidityMintHash) || isLiquidityActionPending}
                  onClick={() =>
                    recoverLiquidity(liquidityMintHash as Hash)
                      .then(() => setLiquidityActionMessage("Liquidity transaction recovered."))
                      .catch((liquidityError) => setLiquidityActionMessage(normalizeWalletError(liquidityError)))
                  }
                >
                  Recover Liquidity
                </button>
              </div>

              {liquidityActionMessage ? (
                <p className="mt-4 break-all text-sm font-semibold text-slate-700">{liquidityActionMessage}</p>
              ) : null}
              {(config.liquidityConfig?.liquidityTransactionHash || liquidityPositions[0]?.transactionHash) ? (
                <a
                  href={`https://basescan.org/tx/${config.liquidityConfig?.liquidityTransactionHash || liquidityPositions[0]?.transactionHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 block break-all text-sm font-semibold text-baseBlue"
                >
                  BaseScan Liquidity Transaction
                </a>
              ) : null}
              <Info className="mt-4" label="Liquidity Action Status" value={liquidityActionStatus} />
            </div>
          </section>

          <section className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-ink">Airdrop</h2>
            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <Info label="Enabled" value={config.airdropEnabled ? "Yes" : "No"} />
              <Info label="Recipient Count" value={String(config.airdropConfig?.recipients?.length || 0)} />
              <Info label="Total Airdrop Amount" value={calculateAirdrop(config).toString()} />
            </div>
            {config.airdropConfig?.recipients?.length ? (
              <div className="mt-5 overflow-hidden rounded-md border border-line">
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Recipient</th>
                        <th className="px-4 py-3">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {config.airdropConfig.recipients.map((recipient, index) => (
                        <tr key={`${recipient.address}-${index}`}>
                          <td className="px-4 py-3 break-all text-slate-700">{recipient.address || "N/A"}</td>
                          <td className="px-4 py-3 text-slate-700">{recipient.amount || "0"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </section>

          {config.status !== "EXECUTED" ? (
            <section className="rounded-lg border border-line bg-white p-6 shadow-sm">
              <h2 className="text-xl font-semibold text-ink">
                {config.status === "FAILED" ? "Retry Verification" : "Check Status"}
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                If a TokenFactory transaction was already submitted, paste the existing transaction hash and verify it
                without sending another transaction.
              </p>
              <label className="mt-5 block">
                <span className="text-sm font-semibold text-ink">Transaction Hash</span>
                <input
                  className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
                  value={transactionHash}
                  onChange={(event) => setTransactionHash(event.target.value.trim())}
                  placeholder="0x..."
                />
              </label>
              <button
                type="button"
                className="mt-5 rounded-md bg-baseBlue px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                disabled={verifying}
                onClick={resumeVerification}
              >
                {verifying ? "Verifying" : config.status === "FAILED" ? "Retry Verification" : "Check Status"}
              </button>
              {verifyMessage ? <p className="mt-4 text-sm font-semibold text-slate-700">{verifyMessage}</p> : null}
            </section>
          ) : null}
          </div>

          <aside className="h-fit rounded-lg border border-line bg-white p-5 shadow-sm xl:sticky xl:top-24">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-ink">Execution Panel</h2>
              <StatusPill status={config.status} />
            </div>
            <div className="mt-4 grid gap-2">
              <Info label="Chain" value={`Base Mainnet / ${config.chainId}`} />
              <Info label="Wallet" value={address ? shortAddress(address) : "Not connected"} />
              <Info label="Token" value={config.tokenAddress || config.token?.address || "N/A"} />
              <Info label="Transaction" value={config.transactionHash || "N/A"} />
              <Info label="Pool" value={poolState?.poolAddress || config.liquidityConfig?.poolAddress || "N/A"} />
              <Info label="Pool Status" value={poolState?.status || config.liquidityConfig?.poolStatus || poolReview.status} />
              <Info label="Liquidity" value={liquidityStatus || "NOT_CONFIGURED"} />
              <Info label="Preflight" value={liquidityPreflight?.status || liquidityPreflightStatus.toUpperCase()} />
            </div>
            <div className="mt-4 grid gap-3">
              {config.tokenAddress ? (
                <Link
                  href={`/tokens/${config.tokenAddress}`}
                  className="rounded-md bg-baseBlue px-4 py-3 text-center text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  View Token
                </Link>
              ) : null}
              {config.transactionHash ? (
                <a
                  href={`https://basescan.org/tx/${config.transactionHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md border border-line bg-white px-4 py-3 text-center text-sm font-semibold text-ink transition hover:border-baseBlue"
                >
                  BaseScan Transaction
                </a>
              ) : null}
              {(poolState?.poolAddress || config.liquidityConfig?.poolAddress) ? (
                <a
                  href={`https://basescan.org/address/${poolState?.poolAddress || config.liquidityConfig?.poolAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md border border-line bg-white px-4 py-3 text-center text-sm font-semibold text-ink transition hover:border-baseBlue"
                >
                  BaseScan Pool
                </a>
              ) : null}
            </div>
          </aside>
        </div>
      ) : (
        <StateCard message="Launch configuration not found." />
      )}
    </main>
  );
}

function getStatusCopy(config: LaunchConfig) {
  if (config.status === "DRAFT") {
    return "Draft configuration saved. No Base Mainnet transaction has been sent by this page.";
  }

  if (config.status === "READY") {
    return "Configuration is ready for a later manual launch step. V2-20 does not send createToken.";
  }

  if (config.status === "CREATING") {
    return "Transaction submitted. Chain verification pending.";
  }

  if (config.status === "EXECUTED") {
    return "Launch verified from chain data and recorded in the platform database.";
  }

  if (config.status === "FAILED") {
    return "Verification failed. Retry Verification only checks an existing transaction hash and does not retry the transaction.";
  }

  return "Launch configuration is cancelled.";
}

function calculateRewards(config: LaunchConfig) {
  if (!config.rewardsEnabled || !config.rewardsConfig) {
    return 0n;
  }

  const total = BigInt(config.totalSupply);
  const bps =
    parseBasisPoints(config.rewardsConfig.platformPercentage || "0") +
    parseBasisPoints(config.rewardsConfig.creatorPercentage || "0") +
    parseBasisPoints(config.rewardsConfig.communityPercentage || "0");
  return (total * bps) / 1000000n;
}

function calculateAirdrop(config: LaunchConfig) {
  if (!config.airdropEnabled || !config.airdropConfig?.recipients) {
    return 0n;
  }

  return config.airdropConfig.recipients.reduce((sum, recipient) => sum + parseWholeAmount(recipient.amount || "0"), 0n);
}

function parseBasisPoints(value: string) {
  const [wholeText, fractionText = ""] = value.split(".");
  return BigInt(wholeText || "0") * 10000n + BigInt((fractionText + "0000").slice(0, 4));
}

function parseWholeAmount(value: string) {
  const wholeText = value.split(".")[0] || "0";
  return /^[0-9]+$/.test(wholeText) ? BigInt(wholeText) : 0n;
}

function getPriceDirectionLabel(direction?: LiquidityConfig["priceDirection"]) {
  if (direction === "QUOTE_PER_TOKEN") {
    return "1 Token = X Quote";
  }

  if (direction === "TOKEN_PER_QUOTE") {
    return "X Token = 1 Quote";
  }

  return "N/A";
}

function normalizeWalletError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (
    lower.includes("user rejected") ||
    lower.includes("user denied") ||
    lower.includes("rejected the request") ||
    message.includes("4001")
  ) {
    return "USER_REJECTED";
  }

  if (lower.includes("revert")) {
    return "TRANSACTION_REVERTED";
  }

  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("429")) {
    return "RPC_RATE_LIMITED";
  }

  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "RPC_TIMEOUT";
  }

  if (lower.includes("fetch failed") || lower.includes("http request failed") || lower.includes("network")) {
    return "RPC_UNAVAILABLE";
  }

  return message;
}

function formatAllowanceStatus(sufficient: boolean | null | undefined) {
  if (sufficient === true) {
    return "Allowance sufficient";
  }

  if (sufficient === false) {
    return "Approval required";
  }

  return "Checking allowance";
}

function formatPreflightBalance(balance?: BalancePreflightRead | null) {
  if (!balance) {
    return "N/A";
  }

  return `${balance.status} (required ${balance.requiredAmount}, current ${balance.currentBalance})`;
}

function formatPreflightApproval(approval?: ApprovalPreflightRead | null) {
  if (!approval) {
    return "N/A";
  }

  return `${approval.status} (required ${approval.requiredAmount}, current ${approval.currentAllowance})`;
}

async function authenticate(address: string, signMessageAsync: (input: { message: string }) => Promise<`0x${string}`>) {
  const nonceResponse = await fetch("/api/auth/nonce", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address })
  });

  if (!nonceResponse.ok) {
    throw new Error("Could not start wallet authentication.");
  }

  const nonceBody = (await nonceResponse.json()) as { nonce: string; message: string };
  const signature = await signMessageAsync({ message: nonceBody.message });
  const sessionResponse = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address,
      nonce: nonceBody.nonce,
      signature
    })
  });

  if (!sessionResponse.ok) {
    const body = (await sessionResponse.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "Wallet authentication failed.");
  }
}

function StateCard({ message }: { message: string }) {
  return (
    <section className="mt-8 rounded-lg border border-line bg-white p-6 shadow-sm">
      <p className="text-sm font-semibold text-slate-700">{message}</p>
    </section>
  );
}

function StatusPill({ status }: { status: LaunchConfig["status"] }) {
  return (
    <span className="inline-flex rounded-full border border-line bg-slate-50 px-3 py-1 text-xs font-semibold text-ink">
      {status}
    </span>
  );
}

function Info({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className={`rounded-md border border-line bg-slate-50 p-4 ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function EditableInfo({
  label,
  value,
  onChange,
  placeholder
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-ink">{label}</span>
      <input
        className="mt-2 w-full rounded-md border border-line px-3 py-3 text-sm outline-none transition focus:border-baseBlue"
        value={value}
        inputMode="decimal"
        onChange={(event) => onChange(event.target.value.trim())}
        placeholder={placeholder}
      />
    </label>
  );
}
