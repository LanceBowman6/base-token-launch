import { getAddress, type Address } from "viem";
import { BASE_USDC_ADDRESS, BASE_WETH_ADDRESS } from "../trading/constants";

export type FeaturedExternalToken = {
  symbol: string;
  expectedName: string;
  address: Address;
  category: "ecosystem" | "meme" | "defi" | "quote" | "btc" | "infra";
  displayOrder: number;
};

export const FEATURED_BASE_EXTERNAL_TOKENS: FeaturedExternalToken[] = [
  {
    symbol: "AERO",
    expectedName: "Aerodrome",
    address: getAddress("0x940181a94a35a4569e4529a3cdfb74e38fd98631"),
    category: "defi",
    displayOrder: 10
  },
  {
    symbol: "VIRTUAL",
    expectedName: "Virtual Protocol",
    address: getAddress("0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b"),
    category: "ecosystem",
    displayOrder: 20
  },
  {
    symbol: "BRETT",
    expectedName: "Brett",
    address: getAddress("0x532f27101965dd16442e59d40670faf5ebb142e4"),
    category: "meme",
    displayOrder: 30
  },
  {
    symbol: "TOSHI",
    expectedName: "Toshi",
    address: getAddress("0xac1bd2486aaf3b5c0fc3fd868558b082a531b2b4"),
    category: "meme",
    displayOrder: 40
  },
  {
    symbol: "DEGEN",
    expectedName: "Degen",
    address: getAddress("0x4ed4e862860bed51a9570b96d89af5e1b0efefed"),
    category: "ecosystem",
    displayOrder: 50
  },
  {
    symbol: "VVV",
    expectedName: "Venice Token",
    address: getAddress("0xacfe6019ed1a7dc6f7b508c02d1b04ec88cc21bf"),
    category: "ecosystem",
    displayOrder: 60
  },
  {
    symbol: "cbBTC",
    expectedName: "Coinbase Wrapped BTC",
    address: getAddress("0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf"),
    category: "btc",
    displayOrder: 70
  },
  {
    symbol: "WBTC",
    expectedName: "Wrapped BTC",
    address: getAddress("0x0555e30da8f98308edb960aa94c0db47230d2b9c"),
    category: "btc",
    displayOrder: 80
  },
  {
    symbol: "LINK",
    expectedName: "ChainLink Token",
    address: getAddress("0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196"),
    category: "infra",
    displayOrder: 90
  },
  {
    symbol: "MORPHO",
    expectedName: "Morpho Token",
    address: getAddress("0xbaa5cc21fd487b8fcc2f632f3f4e8d37262a0842"),
    category: "defi",
    displayOrder: 100
  },
  {
    symbol: "AAVE",
    expectedName: "Aave Token",
    address: getAddress("0x63706e401c06ac8513145b7687a14804d17f814b"),
    category: "defi",
    displayOrder: 110
  },
  {
    symbol: "WELL",
    expectedName: "WELL",
    address: getAddress("0xa88594d404727625a9437c3f886c7643872296ae"),
    category: "defi",
    displayOrder: 120
  },
  {
    symbol: "ZORA",
    expectedName: "Zora",
    address: getAddress("0x1111111111166b7fe7bd91427724b487980afc69"),
    category: "ecosystem",
    displayOrder: 130
  },
  {
    symbol: "USDC",
    expectedName: "USD Coin",
    address: BASE_USDC_ADDRESS,
    category: "quote",
    displayOrder: 140
  },
  {
    symbol: "WETH",
    expectedName: "Wrapped Ether",
    address: BASE_WETH_ADDRESS,
    category: "quote",
    displayOrder: 150
  }
];

export function getFeaturedBaseExternalTokenAddresses() {
  return FEATURED_BASE_EXTERNAL_TOKENS.map((token) => token.address);
}
