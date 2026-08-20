# Base Token Launch

MVP for creating, importing, and discovering ERC-20 tokens on Base Mainnet.

The app is Base Mainnet only:

- Chain ID: `8453`
- Token creation: wallet-confirmed `TokenFactory.createToken`
- Token storage: PostgreSQL + Prisma
- On-chain reads: viem / wagmi

## Requirements

- Node.js
- pnpm
- PostgreSQL
- Base Mainnet RPC URL
- Deployed Base Mainnet `TokenFactory` address

## Environment Variables

Copy `.env.example` and configure real values for the target environment. Do not commit `.env`, `.env.local`, private keys, passwords, RPC secrets, or API secrets.

Public browser variables:

```text
NEXT_PUBLIC_TOKEN_FACTORY_ADDRESS="0xYourBaseMainnetTokenFactory"
NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=""
```

Server-only variables:

```text
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?schema=public"
TOKEN_FACTORY_ADDRESS="0xYourBaseMainnetTokenFactory"
BASE_MAINNET_RPC_URL="https://mainnet.base.org"
AUTH_SECRET="replace-with-a-long-random-secret"
```

`TOKEN_FACTORY_ADDRESS` and `NEXT_PUBLIC_TOKEN_FACTORY_ADDRESS` must point to the same Base Mainnet factory.

Never put secret RPC URLs, database credentials, private keys, or API keys in `NEXT_PUBLIC_` variables.

## Local Verification

```bash
pnpm install
pnpm prisma:generate
pnpm test
pnpm build
```

If `tsc --noEmit` is run directly, run it after `pnpm build` so Next.js has generated `.next/types`.

```bash
pnpm exec tsc --noEmit
```

## Database

Local development can use:

```bash
pnpm prisma:migrate
```

Production should use:

```bash
pnpm prisma:migrate:deploy
pnpm prisma:generate
```

Do not use `prisma migrate reset` or destructive database commands in production.

## Production Build And Start

```bash
pnpm build
pnpm start
```

Production smoke test routes:

```text
/
/tokens
/tokens?search=PTT
/tokens?source=PLATFORM_CREATED
/tokens?source=IMPORTED
/tokens/0xd1ecd86b2ca551e3a9e2ab6d758a6b873e3c45c8
/dashboard
/create
/import
/api/tokens
/api/tokens?search=PTT
```

Smoke tests must not send Base Mainnet transactions, create tokens, import new tokens, or modify metadata.

## Deployment Flow

1. Run local verification.
2. Configure production environment variables.
3. Provision production PostgreSQL.
4. Back up any existing production database.
5. Run `pnpm prisma:migrate:deploy`.
6. Run `pnpm build`.
7. Deploy the Next.js app.
8. Run production smoke tests.
9. Open access to users only after smoke tests pass.

## Base Mainnet Configuration

The production app supports Base Mainnet only. It does not support Base Sepolia, Ethereum Mainnet, or chain switching via URL parameters.

The frontend uses `NEXT_PUBLIC_TOKEN_FACTORY_ADDRESS` so the browser can call the factory through the user's wallet. The server uses `TOKEN_FACTORY_ADDRESS` and `BASE_MAINNET_RPC_URL` to verify submitted receipts before saving tokens.

## Manual Deployment Only

Contract deployment is manual and wallet-confirmed. Do not use automated private-key deployment in the production web runtime.

Historical helper scripts may remain in the repository, but package scripts disable automated Base deployment commands.

## Security Notes

- `DATABASE_URL`, `BASE_MAINNET_RPC_URL`, and `AUTH_SECRET` are server-only.
- Secrets must not use the `NEXT_PUBLIC_` prefix.
- `.env`, `.env.local`, `.next`, `node_modules`, `artifacts`, and `cache` must not be committed.
- API routes validate addresses with viem.
- Search uses Prisma query APIs, not SQL string concatenation.
- Pagination limits API reads to a maximum `limit=100`.
- Metadata URLs only allow `http:` and `https:`.
- Metadata editing requires wallet signature authentication and creator ownership.
- Imported tokens without `creatorAddress` cannot be edited by default.
- Basic security headers are configured in `next.config.ts`.

## Production Readiness Gaps

These are operational items, not MVP code blockers:

- Production database backup policy must be configured by the hosting/database provider.
- Production rate limiting should be added at the hosting layer or in a later app iteration.
- Domain and DNS are not configured by this repository.
- HTTPS should be provided by the production hosting platform.

## Contracts

- `PlatformToken`: OpenZeppelin ERC-20 with fixed 18 decimals. Constructor mints `totalSupply * 10^18` to the creator.
- `TokenFactory`: deploys `PlatformToken`, emits `TokenCreated`, and does not include admin roles, fees, taxes, blacklist logic, pause logic, or upgrade logic.

## V1 Scope

Included:

- Create Token
- Import Existing Base Token
- Explore / Search / Source Filter / Sort / Pagination
- Token Detail
- On-chain Verification
- Creator Balance
- Metadata and Edit Metadata
- Dashboard / My Tokens

Not included:

- Trading
- Swap
- Liquidity
- Price
- Volume
- Charts
- Holder analytics
- Presale
- Bonding curve
- Rankings
