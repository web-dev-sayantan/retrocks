# Deploying Retrocks to Cloudflare Workers

Retrocks is configured to run natively on **Cloudflare Workers** (`workerd`) using `@cloudflare/vite-plugin` v2, `cloudflare.config.ts`, the Cloudflare CLI (`cf`), SQLite-backed Durable Objects, Workers Static Assets, and the Workers Rate Limiting API.

## Architecture Overview

| Component | Configuration | Purpose |
| --- | --- | --- |
| **Worker Entry** | `src/worker.ts` (`entrypoint` in `cloudflare.config.ts`) | Wraps Solid's `virtual:solid-ssr-handler`, binds `env` via `AsyncLocalStorage`, and intercepts WebSocket upgrades for `/api/boards/:id/live` and `/api/poker/:id/live`. |
| **Static Assets** | `.cloudflare/output/v1/` (`ASSETS` via `bindings.assets()`) | Serves hashed client bundles and public assets at the edge. Separate from Node builds in `dist/`. |
| **Durable Objects** | `BOARD_ROOM` (`BoardRoom`), `POINTING_POKER_ROOM` (`PointingPokerRoom`) | SQLite-backed Durable Objects declared via `exports.durableObject({ storage: 'sqlite' })` and bound via `bindings.durableObject(...)`. |
| **Rate Limiter** | `BOARD_CREATE_LIMITER` (`namespace: '1001'`, `limit: 10`, `period: 60`) | Limits board/poker creation to 10 requests per 60 seconds per hashed client IP via `bindings.rateLimit(...)`. |
| **Session Secret** | `SESSION_SECRET` (`bindings.secret()`) | Declares the required runtime secret binding; the value stays out-of-band in `.dev.vars`/`.env` locally and as a Cloudflare Worker secret in production. |
| **Node Compatibility** | `compatibilityFlags: ['nodejs_compat']`, `compatibilityDate: '2026-08-11'` | Provides `node:async_hooks` for per-request context and exposes Worker secrets/vars via `process.env`. |

`cloudflare.config.ts` replaces the legacy `wrangler.jsonc` file and uses `defineConfig`, `bindings`, and `exports` from `cf/config`.

## Prerequisites

- **Node.js** and **pnpm** installed locally.
- A **Cloudflare account** with Workers enabled.
- **Cloudflare CLI (`cf`)** (already included in `devDependencies` — invoke via `pnpm exec cf`).

## Environment Variables & Secrets

All environment variables are declared and validated in `env.ts`:

| Variable | Scope | Required | Notes |
| --- | --- | --- | --- |
| `SESSION_SECRET` | Server (runtime) | **Yes** | Minimum 32 characters. Signs session cookies (HMAC-SHA256). Supports comma-separated rotation (`"new,old"`). Read from `process.env` at boot; never baked into build artifacts. |
| `VITE_APP_NAME` | Client (build-time) | No | Defaults to `Retrocks`. Baked into the client bundle during `pnpm build` — changing it requires a rebuild. |
| `RETROCKS_RUNTIME` | Server (Node only) | No | Leave unset for Cloudflare Workers (defaults to Cloudflare). Only set to `node` for standalone Node builds. |
| `DATABASE_URL` | Server (Node only) | No | Unused on Cloudflare Workers (state lives in SQLite Durable Objects). |

Generate a strong `SESSION_SECRET`:

```bash
openssl rand -base64 32
```

## Local Verification (workerd)

Before deploying, verify the production build locally against `workerd`:

1. Create a `.dev.vars` file at the repo root (git-ignored) with your local secret (`@cloudflare/vite-plugin` v2 also supports `.env` and `.env.local`):

   ```ini
   SESSION_SECRET=replace-with-32-plus-char-random-secret
   ```

2. Run the development server in `workerd`:

   ```bash
   pnpm dev
   ```

   You can also invoke this via `pnpm exec cf dev`.

3. Build and preview the production bundle in `workerd`:

   ```bash
   pnpm build
   pnpm serve
   ```

   `pnpm build` (or `pnpm exec cf build`) writes the Worker and static assets to `.cloudflare/output/v1/`, so Cloudflare builds and standalone Node builds in `dist/` no longer collide. `pnpm serve` runs `vite preview` against that production bundle in `workerd`.

## First-Time Deployment

1. **Authenticate `cf`** with your Cloudflare account (`cf` maintains its own credentials separate from Wrangler):

   ```bash
   pnpm exec cf auth login
   pnpm exec cf auth whoami
   ```

2. **Set the production `SESSION_SECRET`** as a Worker secret. Avoid passing raw secrets on a shared shell command line — prefer setting it in the Cloudflare Dashboard (**Workers & Pages → retrocks → Settings → Variables and Secrets**), uploading via `--secrets-file` on `cf deploy`, or using `cf workers secrets update` without leaving the value in shell history:

   ```bash
   pnpm exec cf workers secrets update SESSION_SECRET --worker retrocks --text "<value>"
   ```

   To verify configured secret names (without revealing values):

   ```bash
   pnpm exec cf workers secrets list --worker retrocks
   ```

3. **Dry-run (optional)** to build and run deployment checks without uploading:

   ```bash
   pnpm build
   pnpm exec cf deploy --prebuilt --dry-run
   ```

4. **Build and deploy to Cloudflare Workers**:

   ```bash
   pnpm deploy
   ```

   `pnpm deploy` runs `pnpm build && pnpm exec cf deploy --prebuilt`, deploying the prebuilt output from `.cloudflare/output/v1/`.

   To customize the app name, set `VITE_APP_NAME` on the deploy command:

   ```bash
   VITE_APP_NAME="My Retrocks" pnpm deploy
   ```

   On the first deploy, `cf` automatically provisions the SQLite-backed Durable Objects (`BoardRoom` and `PointingPokerRoom`) declared in `cloudflare.config.ts` (`--provision` is enabled by default).

## Custom Domains

To serve Retrocks from your own domain instead of `*.workers.dev`:

1. Ensure the domain is active on your Cloudflare account.
2. Either add a **Custom Domain** in the Cloudflare Dashboard (**Workers & Pages → retrocks → Settings → Domains & Routes**), or add a `domains` array to `worker` in `cloudflare.config.ts`:

   ```ts
   domains: [
     'retro.example.com',
     // Or with explicit flags:
     // { hostname: 'retro.example.com', production: true, previews: true },
   ],
   ```

3. Re-run `pnpm deploy`.

## CI/CD (GitHub Actions)

Deployments are automated with GitHub Actions:

- **`.github/workflows/deploy.yml`** deploys to Cloudflare Workers on pushes to `main` and manual `workflow_dispatch` triggers.
- **`.github/workflows/ci.yml`** runs deployment dry-runs on pull requests.

To configure CI deployment on a fork or new repository:

1. Create a Cloudflare API Token with **Edit Cloudflare Workers** permissions.
2. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as GitHub repository secrets.

> **Note:** `SESSION_SECRET` is managed via the Cloudflare Dashboard, `cf workers secrets update`, or `cf deploy --prebuilt --secrets-file`, and persists across deployments — it does not need to be re-uploaded on every CI run.

## Operations & Maintenance

### Rotating `SESSION_SECRET` (Zero Downtime)

`src/server/session.ts` signs cookies with the first secret in a comma-separated list and verifies against all listed secrets:

1. Generate a new secret (`openssl rand -base64 32`).
2. Update the Worker secret with `"<new_secret>,<old_secret>"` via the Cloudflare Dashboard, `--secrets-file`, or:

   ```bash
   pnpm exec cf workers secrets update SESSION_SECRET --worker retrocks --text "<new_secret>,<old_secret>"
   ```

   *(Avoid passing raw secrets on a shared shell command line or saving them in shell history.)*

3. After existing sessions have expired (e.g., 1 week), update `SESSION_SECRET` again with only `"<new_secret>"`.

No rebuild is required because `SESSION_SECRET` is read at runtime.

### Live Logs

Stream real-time observability events and exceptions from the deployed Worker:

```bash
pnpm exec cf observability tail --worker retrocks
```

### Rollbacks

Inspect recent deployments and Worker versions, then route 100% of traffic back to a previous `version_id`:

```bash
pnpm exec cf workers deployments list --worker retrocks
pnpm exec cf workers versions list --worker retrocks
pnpm exec cf workers deployments create --worker retrocks \
  --strategy percentage \
  --versions '[{"version_id":"<version_id>","percentage":100}]'
```

If rolling back across a secret change, pass `--bypass-deployment-checks`.

## Troubleshooting

- **Worker fails at boot with `SESSION_SECRET` validation error**: Confirm the secret is set (`pnpm exec cf workers secrets list --worker retrocks`) and is at least 32 characters long.
- **`VITE_APP_NAME` change did not take effect**: Client `VITE_*` variables are baked into the bundle at build time, not read from Worker runtime vars. Re-run `pnpm build` with the new value and redeploy.
- **WebSocket connections failing behind a proxy**: Ensure your DNS/proxy forwards `Upgrade: websocket` headers to `/api/boards/:id/live` and `/api/poker/:id/live`. Cloudflare Custom Domains handle this automatically.
- **Local dev hitting Node runtime instead of Cloudflare**: Make sure `RETROCKS_RUNTIME` is not set to `node` in your shell environment when running `pnpm dev` or `pnpm build`.
