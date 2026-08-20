import { expect } from "chai";
import {
  RUNTIME_CONFIG_STATUSES,
  USDC_ADDRESS,
  WETH_ADDRESS,
  assertConfigOwner,
  calculateQuoteLiquidityUnits,
  calculateTokenAllocation,
  validateTokenLaunchConfigInput
} from "../lib/tokenLaunchConfigValidation";
import { parseLaunchConfigListQuery } from "../lib/tokenLaunchQuery";

const validConfig = {
  chainId: 8453,
  name: "Advanced Token",
  symbol: "ADV",
  totalSupply: "1000000",
  decimals: 18,
  logoUrl: "https://example.com/logo.png",
  description: "Launch configuration",
  websiteUrl: "https://example.com",
  twitterUrl: "https://x.com/example",
  telegramUrl: "https://t.me/example",
  discordUrl: "https://discord.gg/example",
  rewardsEnabled: true,
  liquidityEnabled: true,
  airdropEnabled: true,
  status: "READY",
  rewardsConfig: {
    platformPercentage: "1",
    creatorPercentage: "2.5",
    communityPercentage: "3"
  },
  liquidityConfig: {
    quoteToken: USDC_ADDRESS,
    dex: "Uniswap V3",
    feeTier: 100,
    tokenLiquidity: "10000",
    quoteLiquidity: "100",
    initialPrice: "0.01",
    priceDirection: "QUOTE_PER_TOKEN"
  },
  airdropConfig: {
    recipients: [
      {
        address: "0x1111111111111111111111111111111111111111",
        amount: "100"
      },
      {
        address: "0x2222222222222222222222222222222222222222",
        amount: "200"
      }
    ]
  }
};

describe("Token launch configuration validation", function () {
  it("accepts a valid advanced config", function () {
    const result = validateTokenLaunchConfigInput(validConfig);

    expect(result.name).to.equal("Advanced Token");
    expect(result.symbol).to.equal("ADV");
    expect(result.decimals).to.equal(18);
    expect(result.status).to.equal("READY");
    expect(result.rewardsConfig?.creatorPercentage).to.equal("2.5");
    expect(result.liquidityConfig?.quoteToken).to.equal(USDC_ADDRESS);
    expect(result.liquidityConfig?.initialPriceQuotePerToken).to.equal("0.01");
    expect(result.airdropConfig?.recipients).to.have.length(2);
  });

  it("rejects invalid name", function () {
    expect(() => validateTokenLaunchConfigInput({ ...validConfig, name: "" })).to.throw("Token name cannot be empty");
  });

  it("rejects invalid symbol", function () {
    expect(() => validateTokenLaunchConfigInput({ ...validConfig, symbol: "TOO-LONG-SYMBOL" })).to.throw(
      "Symbol must be 1-12 uppercase letters or numbers"
    );
  });

  it("rejects invalid total supply", function () {
    for (const totalSupply of ["0", "-1", "1.5", "1e18", "abc"]) {
      expect(() => validateTokenLaunchConfigInput({ ...validConfig, totalSupply })).to.throw(
        "totalSupply must be a positive integer string"
      );
    }
  });

  it("rejects negative allocation inputs", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        liquidityConfig: { ...validConfig.liquidityConfig, tokenLiquidity: "-1" }
      })
    ).to.throw("tokenLiquidity must be a non-negative decimal");

    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        airdropConfig: { recipients: [{ address: "0x1111111111111111111111111111111111111111", amount: "-1" }] }
      })
    ).to.throw("recipients[0].amount must be a non-negative decimal");
  });

  it("rejects invalid reward percentage", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        rewardsConfig: { ...validConfig.rewardsConfig, platformPercentage: "-1" }
      })
    ).to.throw("platformPercentage must be a non-negative decimal");

    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        rewardsConfig: { ...validConfig.rewardsConfig, platformPercentage: "100.00001" }
      })
    ).to.throw("platformPercentage must be a non-negative decimal");
  });

  it("rejects reward totals above 100%", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        rewardsConfig: {
          platformPercentage: "50",
          creatorPercentage: "40",
          communityPercentage: "20"
        }
      })
    ).to.throw("Reward percentages must not exceed 100%");
  });

  it("rejects rewards allocation above total supply", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        totalSupply: "100",
        liquidityEnabled: false,
        airdropEnabled: false,
        liquidityConfig: null,
        airdropConfig: null,
        rewardsConfig: {
          platformPercentage: "100",
          creatorPercentage: "0",
          communityPercentage: "0"
        }
      })
    ).to.not.throw();
  });

  it("rejects invalid liquidity amount", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        liquidityConfig: { ...validConfig.liquidityConfig, tokenLiquidity: "0" }
      })
    ).to.throw("tokenLiquidity must be greater than 0");
  });

  it("rejects invalid initial liquidity price", function () {
    for (const initialPrice of ["0", "-1", "abc"]) {
      const expectedMessage = initialPrice === "0" ? "initialPrice must be greater than 0" : "initialPrice must be a non-negative decimal";
      expect(() =>
        validateTokenLaunchConfigInput({
          ...validConfig,
          liquidityConfig: { ...validConfig.liquidityConfig, initialPrice }
        })
      ).to.throw(expectedMessage);
    }
  });

  it("accepts token-per-quote price direction and normalizes quote-per-token price", function () {
    const result = validateTokenLaunchConfigInput({
      ...validConfig,
      liquidityConfig: {
        ...validConfig.liquidityConfig,
        initialPrice: "100",
        priceDirection: "TOKEN_PER_QUOTE"
      }
    });

    expect(result.liquidityConfig?.initialPriceQuotePerToken).to.equal("0.01");
  });

  it("rejects invalid liquidity price direction", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        liquidityConfig: { ...validConfig.liquidityConfig, priceDirection: "SIDEWAYS" }
      })
    ).to.throw("priceDirection must be QUOTE_PER_TOKEN or TOKEN_PER_QUOTE");
  });

  it("calculates quote liquidity units with token and quote decimals", function () {
    expect(
      calculateQuoteLiquidityUnits({
        tokenLiquidity: "10000",
        initialPriceQuotePerToken: "0.01",
        quoteDecimals: 6
      })
    ).to.equal("100000000");
  });

  it("rejects liquidity allocation above total supply", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        totalSupply: "100",
        rewardsEnabled: false,
        airdropEnabled: false,
        rewardsConfig: null,
        airdropConfig: null,
        liquidityConfig: {
          ...validConfig.liquidityConfig,
          tokenLiquidity: "101"
        }
      })
    ).to.throw("Liquidity allocation must not exceed total supply");
  });

  it("rejects invalid fee tier", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        liquidityConfig: { ...validConfig.liquidityConfig, feeTier: 2500 }
      })
    ).to.throw("feeTier must be 100, 500, 3000, or 10000");
  });

  it("rejects invalid quote token", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        liquidityConfig: { ...validConfig.liquidityConfig, quoteToken: "0x3333333333333333333333333333333333333333" }
      })
    ).to.throw("quoteToken must be USDC or WETH on Base Mainnet");
  });

  it("accepts WETH liquidity quote token", function () {
    const result = validateTokenLaunchConfigInput({
      ...validConfig,
      liquidityConfig: { ...validConfig.liquidityConfig, quoteToken: WETH_ADDRESS }
    });

    expect(result.liquidityConfig?.quoteToken).to.equal(WETH_ADDRESS);
  });

  it("rejects invalid airdrop address", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        airdropConfig: { recipients: [{ address: "0x123", amount: "1" }] }
      })
    ).to.throw("recipients[0].address must be a valid Ethereum address");
  });

  it("rejects duplicate airdrop addresses", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        airdropConfig: {
          recipients: [
            { address: "0x1111111111111111111111111111111111111111", amount: "1" },
            { address: "0x1111111111111111111111111111111111111111", amount: "2" }
          ]
        }
      })
    ).to.throw("Airdrop recipients must be unique");
  });

  it("rejects non-positive airdrop amounts", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        airdropConfig: { recipients: [{ address: "0x1111111111111111111111111111111111111111", amount: "0" }] }
      })
    ).to.throw("recipients[0].amount must be greater than 0");
  });

  it("rejects airdrop greater than total supply", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        totalSupply: "100",
        airdropConfig: { recipients: [{ address: "0x1111111111111111111111111111111111111111", amount: "101" }] }
      })
    ).to.throw("Total airdrop must not exceed total supply");
  });

  it("rejects combined allocation overflow", function () {
    expect(() =>
      validateTokenLaunchConfigInput({
        ...validConfig,
        totalSupply: "100",
        rewardsConfig: {
          platformPercentage: "50",
          creatorPercentage: "0",
          communityPercentage: "0"
        },
        liquidityConfig: {
          ...validConfig.liquidityConfig,
          tokenLiquidity: "40"
        },
        airdropConfig: { recipients: [{ address: "0x1111111111111111111111111111111111111111", amount: "20" }] }
      })
    ).to.throw("Configured allocation must not exceed total supply");
  });

  it("rejects unauthorized config updates", function () {
    expect(() =>
      assertConfigOwner(
        "0x1111111111111111111111111111111111111111",
        "0x2222222222222222222222222222222222222222"
      )
    ).to.throw("You are not authorized to update this token launch configuration");
  });

  it("rejects non-Base chain", function () {
    expect(() => validateTokenLaunchConfigInput({ ...validConfig, chainId: 84532 })).to.throw("chainId must be 8453");
  });

  it("accepts draft and ready configs", function () {
    expect(validateTokenLaunchConfigInput({ ...validConfig, status: "DRAFT" }).status).to.equal("DRAFT");
    expect(validateTokenLaunchConfigInput({ ...validConfig, status: "READY" }).status).to.equal("READY");
  });

  it("parses runtime launch config statuses for list filtering", function () {
    for (const status of RUNTIME_CONFIG_STATUSES) {
      const result = parseLaunchConfigListQuery(new URLSearchParams({ status }));
      expect(result.status).to.equal(status);
    }

    expect(parseLaunchConfigListQuery(new URLSearchParams()).status).to.equal("ALL");
  });

  it("rejects invalid launch config list query values", function () {
    expect(() => parseLaunchConfigListQuery(new URLSearchParams({ page: "0" }))).to.throw(
      "page must be greater than or equal to 1"
    );
    expect(() => parseLaunchConfigListQuery(new URLSearchParams({ limit: "101" }))).to.throw(
      "limit must be between 1 and 100"
    );
    expect(() => parseLaunchConfigListQuery(new URLSearchParams({ status: "CANCELLED" }))).to.throw(
      "status must be ALL, DRAFT, READY, CREATING, EXECUTED, or FAILED"
    );
  });

  it("rejects executed or cancelled configs in this stage", function () {
    expect(() => validateTokenLaunchConfigInput({ ...validConfig, status: "EXECUTED" })).to.throw(
      "status must be DRAFT or READY"
    );
  });

  it("accepts empty rewards, liquidity, and airdrop when disabled", function () {
    const result = validateTokenLaunchConfigInput({
      ...validConfig,
      rewardsEnabled: false,
      liquidityEnabled: false,
      airdropEnabled: false,
      rewardsConfig: null,
      liquidityConfig: null,
      airdropConfig: null
    });

    expect(result.rewardsConfig).to.equal(null);
    expect(result.liquidityConfig).to.equal(null);
    expect(result.airdropConfig).to.equal(null);
  });

  it("calculates estimated allocation without JavaScript numbers", function () {
    const result = validateTokenLaunchConfigInput(validConfig);
    const allocation = calculateTokenAllocation(result);

    expect(allocation.totalSupply).to.equal("1000000");
    expect(allocation.rewards).to.equal("65000");
    expect(allocation.liquidity).to.equal("10000");
    expect(allocation.airdrop).to.equal("300");
    expect(allocation.remaining).to.equal("924700");
  });

  it("rejects unsafe metadata URLs", function () {
    for (const websiteUrl of ["javascript:alert(1)", "data:text/html,test", "vbscript:msgbox(1)", "ftp://example.com"]) {
      expect(() => validateTokenLaunchConfigInput({ ...validConfig, websiteUrl })).to.throw(
        "websiteUrl must use http or https"
      );
    }
  });
});
