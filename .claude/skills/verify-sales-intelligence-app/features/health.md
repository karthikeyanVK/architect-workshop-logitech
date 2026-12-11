# Health & configuration

The `/api/health` readiness probe reports whether the app is fully configured and both backends (SQL, Cosmos DB) are reachable. The UI shows a coloured dot in the header and a banner if unhealthy.

## Sub-features

- GET /api/health → JSON readiness report
- `ready: true` iff config is complete, SQL answers `SELECT 1`, and Cosmos count succeeds
- `missing[]` lists config key names (never values/secrets) when env vars are absent
- `warnings[]` lists non-fatal issues (e.g., readonly SQL login not set)
- UI HealthDot: green (ready), yellow (warnings), red (failed)
- UI HealthBanner: shown only when `ready:false` or `failed:true`

## How to get to it (user POV)

- **Programmatically:** `GET http://localhost:3000/api/health`
- **In the UI:** the small coloured dot in the top-right of the header; a yellow/red banner below the header when there are issues.

## Driving it with Playwright

```ts
// e2e/chat-api.spec.ts

const res = await request.get("http://localhost:3000/api/health");
expect(res.status()).toBe(200);
const body = await res.json();

// Always present fields
expect(body).toHaveProperty("ready");   // boolean
expect(body).toHaveProperty("missing"); // string[]
expect(body).toHaveProperty("sql");     // { ok: boolean }
expect(body).toHaveProperty("cosmos");  // { ok: boolean, documents?: number }

// Security: response must never contain credential values
expect(JSON.stringify(body)).not.toContain("password");
expect(JSON.stringify(body)).not.toContain("apiKey");

// Missing entries are key names only (not URLs or values)
for (const m of body.missing) {
  expect(typeof m).toBe("string");
  expect(m).not.toMatch(/^https?:/);
}
```

## Gotchas

- `/api/health` skips the SQL and Cosmos checks when `missing[]` is non-empty (returns `NOT_CONFIGURED` for both). The check runs only when config is complete.
- The HealthBanner and HealthDot are React client components that poll `/api/health`; they appear on page load and do not require a user action to trigger.
- In an unconfigured CI environment, `ready` is `false` and `missing` lists key names. The chat API returns 503 in this state.
