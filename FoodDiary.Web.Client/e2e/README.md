# E2E Smoke

This folder contains lightweight Playwright smoke tests for the client and admin apps.

Goals:

- verify the public client shell starts
- verify client auth and dashboard entry flows
- verify the admin shell starts
- verify auth redirect behavior
- verify core admin routes render with mocked API responses

Local run:

```bash
npm run test:e2e:admin:smoke
npm run test:e2e:client:smoke
npm run test:e2e:client:network-audit
```

Interactive UI mode:

```bash
npm run test:e2e:admin:smoke:ui
npm run test:e2e:client:smoke:ui
```

Notes:

- the suites use mocked HTTP responses and do not depend on a running backend
- admin smoke starts the Angular admin dev server on `http://127.0.0.1:4301`
- client smoke starts the Angular client dev server on `http://127.0.0.1:4201`
- CI runs both smoke suites after the corresponding unit tests and builds
- deterministic API fixtures cover public, authenticated user, admin, meal-plan detail, and lesson-detail states
- `client-smoke/auth-realtime.spec.ts` checks the Telegram callback through the real page/SDK and email verification through the real SignalR client, with HTTP negotiation and WebSocket frames controlled by Playwright. These are frontend contract scenarios; they do not contact Telegram or prove real backend email delivery.
- `admin-smoke/moderation-workflow.spec.ts` exercises the real moderation dialog, request payloads, cancellation, errors and retry against contract-validated HTTP fixtures.
- the client network audit covers authenticated routes separately from smoke CI. It prints and attaches a route-to-endpoint table and `network-audit.json`. Each route must complete one notification hub handshake, load the feed and reach an idle API window. The audit rejects redirects, runtime errors, duplicate identical GET requests, transport failures (status 0), and HTTP status 400 and above.
- the default initial-load budget is 8 requests, including 5 shared requests for the session, user info, activity, unread count and notification feed. Profile, statistics and weekly check-in each allow 9 requests. The dietologist client dashboard allows 11 for the shared requests plus client selection, dashboard, goals, recommendations, tasks and templates. Review these limits when adding endpoints.

## Live passkey journey

`npm run test:e2e:client:live` runs the [owned runtime journeys](../../docs/ai/RELIABILITY_VERIFICATION.md) with a local API and database. Install full Chromium with `npx playwright install chromium` for the standalone window.

`client-live/passkeys.spec.ts` uses the proxy's `localhost` name because WebAuthn rejects numeric relying-party IDs. It registers a discoverable credential in a virtual authenticator, signs in from a browser and a Chromium standalone window, and checks replay and revocation. The window exercises standalone display mode. Installing a PWA on an actual phone and using the system credential manager still require device checks.
