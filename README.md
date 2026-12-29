# ClassHub

Multi-section academic management platform (Web + Android).

## Prerequisites

- **Node.js:** `v24.21.0` (satisfies Next.js 16 `>=20.9.0` and Expo SDK 58 `^24.3.0`)
- **pnpm:** `v11.25.0`

## Monorepo Structure

- `apps/web` (`@classhub/web`): Next.js 16 App Router + Tailwind CSS web shell
- `apps/mobile` (`@classhub/mobile`): Expo SDK 58 + Expo Router Android shell
- `packages/config` (`@classhub/config`): Shared TypeScript, ESLint, and Prettier configuration
- `packages/types` (`@classhub/types`): Shared TypeScript types
- `packages/shared` (`@classhub/shared`): Shared domain rules and Zod schemas
- `packages/api` (`@classhub/api`): Shared typed API helpers

## Commands

```bash
pnpm install
pnpm -r --if-present lint
pnpm -r --if-present typecheck
pnpm --filter @classhub/web build
pnpm --filter @classhub/mobile exec npx expo-doctor
pnpm --filter @classhub/mobile exec npx expo export --platform android
```
