import { expect } from "chai";
import { createSessionValue, readSessionAddressFromValue } from "../lib/auth";
import { validateTokenMetadataInput } from "../lib/metadataValidation";
import { parseTokenListQuery } from "../lib/tokenExplore";
import { validateTokenCreateInput } from "../lib/tokenValidation";

const validPayload = {
  address: "0x1111111111111111111111111111111111111111",
  name: "Step5 Token",
  symbol: "S5",
  totalSupply: "1000000",
  decimals: 18,
  creatorAddress: "0x2222222222222222222222222222222222222222",
  factoryAddress: "0x3333333333333333333333333333333333333333",
  transactionHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  blockNumber: "123456",
  chainId: 8453
};

describe("Token API validation", function () {
  it("accepts and normalizes a valid token payload", function () {
    const result = validateTokenCreateInput({
      ...validPayload,
      address: "0x1111111111111111111111111111111111111111".toUpperCase().replace("0X", "0x")
    });

    expect(result.address).to.equal(validPayload.address);
    expect(result.chainId).to.equal(8453);
    expect(result.totalSupply).to.equal("1000000");
  });

  it("rejects an invalid token address", function () {
    expect(() =>
      validateTokenCreateInput({
        ...validPayload,
        address: "0x123"
      })
    ).to.throw("Token address is invalid");
  });

  it("rejects the wrong chain ID", function () {
    expect(() =>
      validateTokenCreateInput({
        ...validPayload,
        chainId: 84532
      })
    ).to.throw("chainId must be 8453");
  });

  it("rejects missing required fields", function () {
    const { transactionHash, ...payload } = validPayload;

    expect(() => validateTokenCreateInput(payload)).to.throw("transactionHash is required");
  });

  it("rejects invalid totalSupply values", function () {
    expect(() =>
      validateTokenCreateInput({
        ...validPayload,
        totalSupply: "0"
      })
    ).to.throw("Total supply must be a positive integer string");
  });

  it("keeps large totalSupply values as strings", function () {
    const largeSupply = "1000000000000000000000000000000000000000000000000000000";
    const result = validateTokenCreateInput({
      ...validPayload,
      totalSupply: largeSupply
    });

    expect(result.totalSupply).to.equal(largeSupply);
  });

  it("rejects decimal, negative, scientific, and padded invalid supplies", function () {
    for (const totalSupply of ["1.5", "-1", "1e18", "abc", " "]) {
      expect(() =>
        validateTokenCreateInput({
          ...validPayload,
          totalSupply
        })
      ).to.throw();
    }
  });

  it("rejects invalid factory and transaction inputs", function () {
    expect(() =>
      validateTokenCreateInput({
        ...validPayload,
        factoryAddress: "0x123"
      })
    ).to.throw("Factory address is invalid");

    expect(() =>
      validateTokenCreateInput({
        ...validPayload,
        transactionHash: "0x123"
      })
    ).to.throw("Transaction hash is invalid");
  });

  it("accepts valid Explore query filters", function () {
    const query = parseTokenListQuery(
      new URLSearchParams("search=PTT&source=PLATFORM_CREATED&sort=name_asc&page=2&limit=10")
    );

    expect(query.search).to.equal("PTT");
    expect(query.source).to.equal("PLATFORM_CREATED");
    expect(query.sort).to.equal("name_asc");
    expect(query.page).to.equal(2);
    expect(query.limit).to.equal(10);
    expect(query.skip).to.equal(10);
  });

  it("rejects invalid Explore source filters", function () {
    expect(() => parseTokenListQuery(new URLSearchParams("source=UNKNOWN"))).to.throw(
      "source must be ALL, PLATFORM_CREATED, or IMPORTED"
    );
  });

  it("rejects invalid Explore sort options", function () {
    expect(() => parseTokenListQuery(new URLSearchParams("sort=trending"))).to.throw(
      "sort must be newest, oldest, name_asc, or name_desc"
    );
  });

  it("rejects invalid Explore pagination", function () {
    expect(() => parseTokenListQuery(new URLSearchParams("page=0"))).to.throw(
      "page must be greater than or equal to 1"
    );
    expect(() => parseTokenListQuery(new URLSearchParams("limit=101"))).to.throw(
      "limit must be between 1 and 100"
    );
  });

  it("handles Explore search edge cases without SQL construction", function () {
    const query = parseTokenListQuery(new URLSearchParams("search=' OR 1=1 --&page=1&limit=20"));

    expect(query.search).to.equal("' OR 1=1 --");
    expect(query.page).to.equal(1);
    expect(query.limit).to.equal(20);
  });

  it("rejects overlong Explore search strings", function () {
    expect(() => parseTokenListQuery(new URLSearchParams(`search=${"a".repeat(121)}`))).to.throw(
      "search must be 120 characters or less"
    );
  });

  it("accepts empty metadata and trims optional metadata fields", function () {
    const result = validateTokenMetadataInput({
      logoUrl: " ",
      description: "  hello  ",
      websiteUrl: null
    });

    expect(result.logoUrl).to.equal(null);
    expect(result.description).to.equal("hello");
    expect(result.websiteUrl).to.equal(null);
  });

  it("rejects unsafe metadata URLs", function () {
    for (const websiteUrl of ["javascript:alert(1)", "data:text/html,test", "file:///tmp/a", "ftp://example.com"]) {
      expect(() => validateTokenMetadataInput({ websiteUrl })).to.throw("websiteUrl must use http or https");
    }
  });

  it("rejects protected metadata fields", function () {
    for (const field of ["source", "factoryAddress", "creatorAddress", "transactionHash", "chainId"]) {
      expect(() => validateTokenMetadataInput({ [field]: "x" })).to.throw(`${field} cannot be updated`);
    }
  });

  it("rejects overlong metadata descriptions", function () {
    expect(() => validateTokenMetadataInput({ description: "a".repeat(1001) })).to.throw(
      "description must be 1000 characters or fewer"
    );
  });

  it("reads valid auth sessions and rejects tampered sessions", function () {
    const session = createSessionValue(validPayload.creatorAddress);
    const sessionAddress = readSessionAddressFromValue(session);
    const [sessionAddressPart, expiresAtText] = session.split(".");
    const tampered = `${sessionAddressPart}.${expiresAtText}.${"0".repeat(64)}`;

    expect(sessionAddress).to.equal(validPayload.creatorAddress);
    expect(readSessionAddressFromValue(tampered)).to.equal(null);
    expect(readSessionAddressFromValue("bad.session")).to.equal(null);
  });
});
