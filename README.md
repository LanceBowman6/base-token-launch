# Base Token Launch

MVP for creating and discovering ERC-20 tokens on Base. Step 2 includes the project scaffold, Token Factory contracts, contract tests, Base Sepolia/Mainnet Hardhat network configuration, and a minimal wallet connection homepage.

## Stack

- Next.js
- React
- TypeScript
- Tailwind CSS
- wagmi
- viem
- Hardhat
- Solidity
- OpenZeppelin ERC-20

## Environment

Copy `.env.example` to `.env.local` for frontend values and `.env` for Hardhat deployment values.

```text
NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL=
NEXT_PUBLIC_BASE_MAINNET_RPC_URL=
NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=
NEXT_PUBLIC_TOKEN_FACTORY_ADDRESS=

BASE_SEPOLIA_RPC_URL=
BASE_MAINNET_RPC_URL=
DEPLOYER_PRIVATE_KEY=
```

Never commit private keys, API secrets, `.env`, or `.env.local`.

## Base Networks

- Base Sepolia: chain ID `84532`
- Base Mainnet: chain ID `8453`

Development and testing should use Base Sepolia first. Base Mainnet is configured for production deployment only.

## Commands

```bash
pnpm install
pnpm compile
pnpm test
pnpm deploy:base-sepolia
pnpm dev
```

Equivalent Hardhat commands:

```bash
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.ts --network baseSepolia
```

## Contracts

- `PlatformToken`: standard OpenZeppelin ERC-20 with fixed 18 decimals. The constructor mints `totalSupply * 10^18` to the creator.
- `TokenFactory`: deploys `PlatformToken`, emits `TokenCreated`, and does not include admin roles, fees, taxes, blacklist logic, pause logic, or upgrade logic.
