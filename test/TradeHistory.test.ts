import { expect } from "chai";
import { encodeEventTopics, encodeFunctionData, encodeAbiParameters, pad, toHex, type Address } from "viem";
import { ERC20_TRADING_ABI, UNISWAP_V3_SWAP_ROUTER_02_ABI } from "../lib/trading/abis";
import { BASE_USDC_ADDRESS, TRADING_CHAIN_ID } from "../lib/trading/constants";
import { extractAmountOutFromLogs } from "../lib/tradeChainVerification";
import {
  getBaseScanTxUrl,
  getTradeTokenPair,
  normalizeTradeHash,
  parseTradeListQuery,
  validateTradeCreateInput
} from "../lib/tradeValidation";

const validTrade = {
  transactionHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  walletAddress: "0x1111111111111111111111111111111111111111",
  chainId: TRADING_CHAIN_ID,
  tokenAddress: "0x2222222222222222222222222222222222222222",
  tokenSymbol: "PTT",
  side: "BUY"
};

describe("Trade history validation", function () {
  it("accepts and normalizes a valid trade", function () {
    const trade = validateTradeCreateInput(validTrade);

    expect(trade.transactionHash).to.equal(validTrade.transactionHash);
    expect(trade.walletAddress).to.equal(validTrade.walletAddress);
    expect(trade.chainId).to.equal(8453);
    expect(trade.side).to.equal("BUY");
  });

  it("rejects invalid transaction hashes and wallet addresses", function () {
    expect(() => validateTradeCreateInput({ ...validTrade, transactionHash: "0x123" })).to.throw(
      "transactionHash must be a valid transaction hash"
    );
    expect(() => validateTradeCreateInput({ ...validTrade, walletAddress: "bad" })).to.throw(
      "walletAddress must be a valid Ethereum address"
    );
  });

  it("rejects invalid chain and side", function () {
    expect(() => validateTradeCreateInput({ ...validTrade, chainId: 84532 })).to.throw("chainId must be 8453");
    expect(() => validateTradeCreateInput({ ...validTrade, side: "HOLD" })).to.throw("side must be BUY or SELL");
  });

  it("rejects malformed token symbol values", function () {
    expect(() => validateTradeCreateInput({ ...validTrade, tokenSymbol: "" })).to.throw("tokenSymbol is invalid");
    expect(() => validateTradeCreateInput({ ...validTrade, tokenSymbol: "A".repeat(33) })).to.throw("tokenSymbol is invalid");
  });

  it("parses trade pagination and filters", function () {
    const query = parseTradeListQuery(
      new URLSearchParams(`wallet=${validTrade.walletAddress}&token=${validTrade.tokenAddress}&page=2&limit=25`)
    );

    expect(query.wallet).to.equal(validTrade.walletAddress);
    expect(query.token).to.equal(validTrade.tokenAddress);
    expect(query.page).to.equal(2);
    expect(query.limit).to.equal(25);
    expect(query.skip).to.equal(25);
  });

  it("rejects invalid pagination", function () {
    expect(() => parseTradeListQuery(new URLSearchParams("page=0"))).to.throw("page must be greater than or equal to 1");
    expect(() => parseTradeListQuery(new URLSearchParams("limit=101"))).to.throw("limit must be between 1 and 100");
  });

  it("maps buy and sell token pairs without using number amounts", function () {
    const buy = getTradeTokenPair({
      side: "BUY",
      tokenAddress: validTrade.tokenAddress,
      tokenSymbol: "PTT"
    });
    const sell = getTradeTokenPair({
      side: "SELL",
      tokenAddress: validTrade.tokenAddress,
      tokenSymbol: "PTT"
    });

    expect(buy.inputTokenAddress).to.equal(BASE_USDC_ADDRESS);
    expect(buy.outputTokenSymbol).to.equal("PTT");
    expect(sell.inputTokenSymbol).to.equal("PTT");
    expect(sell.outputTokenAddress).to.equal(BASE_USDC_ADDRESS);
  });

  it("normalizes transaction hashes and builds BaseScan URLs", function () {
    const hash = normalizeTradeHash(validTrade.transactionHash.toUpperCase().replace("0X", "0x"));

    expect(hash).to.equal(validTrade.transactionHash);
    expect(getBaseScanTxUrl(hash)).to.equal(`https://basescan.org/tx/${validTrade.transactionHash}`);
  });

  it("encodes supported buy and sell router calldata", function () {
    const buyCall = encodeFunctionData({
      abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn: BASE_USDC_ADDRESS,
          tokenOut: validTrade.tokenAddress as Address,
          fee: 100,
          recipient: validTrade.walletAddress as Address,
          amountIn: 1000000n,
          amountOutMinimum: 1n,
          sqrtPriceLimitX96: 0n
        }
      ]
    });
    const sellCall = encodeFunctionData({
      abi: UNISWAP_V3_SWAP_ROUTER_02_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn: validTrade.tokenAddress as Address,
          tokenOut: BASE_USDC_ADDRESS,
          fee: 100,
          recipient: validTrade.walletAddress as Address,
          amountIn: 1000000000000000000n,
          amountOutMinimum: 1n,
          sqrtPriceLimitX96: 0n
        }
      ]
    });

    expect(buyCall).to.match(/^0x/);
    expect(sellCall).to.match(/^0x/);
    expect(buyCall).to.not.equal(sellCall);
  });

  it("extracts amountOut from output token transfer logs", function () {
    const topics = encodeEventTopics({
      abi: ERC20_TRADING_ABI,
      eventName: "Transfer",
      args: {
        from: "0x9999999999999999999999999999999999999999",
        to: validTrade.walletAddress
      }
    });
    const logs = [
      {
        address: validTrade.tokenAddress,
        topics,
        data: encodeAbiParameters([{ type: "uint256" }], [123n]),
        blockNumber: 1n,
        transactionHash: validTrade.transactionHash,
        transactionIndex: 0,
        blockHash: `0x${"1".repeat(64)}`,
        logIndex: 0,
        removed: false
      }
    ];

    expect(
      extractAmountOutFromLogs({
        logs,
        outputTokenAddress: validTrade.tokenAddress,
        walletAddress: validTrade.walletAddress
      })
    ).to.equal(123n);
  });
});
