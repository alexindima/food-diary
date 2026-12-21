# Browser sessions

The user website and admin UI authenticate through opaque HttpOnly cookies in
the existing API (ADR 0058). Telegram's server bot retains bearer authentication.

## Google sign-in on the user website

The Google button opens the account chooser only on a click. The web client
posts the one-time authorization code to the existing Google login endpoint
with `authorizationCode: true` and `X-FoodDiary-Client: web`. The API checks the
browser Origin, exchanges the code and validates the signed ID token before
applying the usual account linking and session rules. Native login, admin
authentication and profile linking continue to send ID tokens.

Before deploying, verify that the API's existing `GoogleAuth__ClientId` matches
the website's OAuth web client in Google Cloud. Register the website under
Authorized JavaScript origins for that same client.

In production, keep these settings in `/etc/fooddiary/google-auth.env` on the
server, owned by root with mode `0600`.

- `GoogleAuth__ClientSecret` holds the secret for that OAuth web client.
- `GoogleAuth__BrowserOrigin` is the exact website origin, such as
  `https://fooddiary.club`. Include any non-default port and omit the path and
  trailing slash. Use HTTPS outside local development.

Only `api` and `api-green` load this optional file. Keep the secret out of
the shared `fooddiary.env`, client builds, and logs. Creating or updating the
file leaves running containers unchanged. The next deployment applies it
when Compose creates the new API container. Without the exchange settings,
the API cannot complete Google sign-in on the website. After deployment,
verify sign-in with a linked account and cancellation of the chooser.

## Forwarded proxy configuration

Production Nginx uses host networking and reaches the bridge-network API through
the Compose gateway. Before recreating API, deployment runs
`python3 scripts/deploy/configure_forwarded_proxy.py` from `/opt/fooddiary`.
It discovers the existing default bridge through the running Compose PostgreSQL
container and atomically writes `.forwarded-proxy.env`, loaded only by API.
Only the exact gateway addresses are trusted, with a one-hop forwarding limit;
the whole Docker subnet is not trusted. Regenerate this file after recreating the
network, including during manual deployment. Missing or ambiguous topology stops
deployment before database writers are stopped.

Correcting a deployment that previously saw HTTP changes cookie names to the
HTTPS `__Host-` prefix. Previously issued unprefixed cookies require a fresh
sign-in after this rollout; do not accept weaker legacy cookie names on HTTPS
as a workaround.

Without this trust, API sees HTTP behind TLS termination and rejects the HTTPS
admin origin with `403 Authentication.InvalidBrowserRequest` before consuming
the SSO code. The ordinary site's CORS allowlist can hide this topology mistake.
Keep production admin same-origin validation enabled. A rejected SSO attempt
removes its code from the recovery return URL, so the access-denied page cannot
automatically exchange the same code again.
After Nginx readiness, deployment probes this endpoint through the local TLS
proxy with the real admin origin and an intentionally invalid code. It requires
the invalid-code `401`; an origin-validation `403` fails deployment.

Password failure cooldowns and the independent request budgets for each sign-in
method are documented in [Authentication throttling](AUTHENTICATION_THROTTLING.md).

## Facebook Login for the user website and installed PWA

The feature defaults to disabled. Apply the `AddFacebookIdentity` migration
before rolling out the new API, even when the button is hidden. The two nullable
columns store the Meta application ID and the app-scoped user ID. FoodDiary
does not store Facebook access tokens.

### Facebook Login on the website and installed PWA

The login and registration forms offer Facebook when the API reports the
provider is enabled. Use the ordinary website sign-in page (`/?auth=login`) or
the standalone form (`/mobile/login`). The profile security page
(`/profile?section=security`) supports linking an existing account. No special
query parameter is required. Cancelling sign-in returns the user to the
ordinary login form on retry. If linking is required, the user signs in with
an existing method and then returns to profile security.

### Server configuration and smoke checks

1. In the [Meta app dashboard](https://developers.facebook.com/apps/), configure
   Facebook Login for the website. Allow only the intended HTTPS return URL.
   The production URL is `https://fooddiary.club/auth/facebook/callback`.
   For testing, use a separate app and the same path on a test HTTPS origin.
   Review the privacy policy, data deletion instructions and required permissions
   (`public_profile` and `email`) before opening access beyond testers.
2. Configure the API environment. Provide `FacebookAuth__AppId` and
   `FacebookAuth__AppSecret` using server-side configuration. Keep the secret
   out of the client, logs and repository. Set `FacebookAuth__RedirectUri`
   to the exact allowed URL and `FacebookAuth__GraphVersion` to the supported
   Graph version (default `v27.0`). Set `FacebookAuth__Enabled=true` only
   when the configuration is complete. Restart the API after a change.
3. With a Meta test account, open the login page and complete consent in the
   same browser. Check the email confirmation message for a new address. Repeat
   in the installed PWA and verify that a reload keeps the same diary. Test
   cancellation and refusal of email access. A new account needs an email.
   A returning linked user may sign in without sharing email again.
4. For an existing email, sign in with the established method, verify the
   address and use **Profile → Security and sign-in → Connect Facebook**.
   Linking requires a matching email. Verify the diary ID is unchanged.

The API issues an HttpOnly correlation cookie for ten minutes. Each new start
replaces any previous attempt in that browser. The callback also requires the
initiating tab's state and, for linking, the original FoodDiary session. A
return to a separate browser fails safely. Retry in the original browser.
Keep query strings and referrers out of callback logs. The admin UI, native
shell and Telegram Mini App have no Facebook entry point.

To disable the method, set `FacebookAuth__Enabled=false` and restart the API.
Preserve stored bindings and provide password recovery for affected users.

## Passkeys for the user website and installed PWA

An existing user adds a passkey in **Profile → Security and sign-in**. Adding
or removing a key requires an ordinary browser session created less than ten
minutes ago. A restored session keeps its original sign-in time. Administrators
also retain the existing password or Google confirmation policy for credential
changes. A passkey cannot start an administrative session.

The dashboard can also offer setup after a repeat password or Google sign-in.
Registration counts as the first sign-in. The client remembers this per account
in local browser storage. Restoring a session or opening the installed PWA
does not trigger the offer. During the ten-minute window the dashboard checks
for existing keys on supported browsers and waits for the user to select setup
before requesting registration options. A missing or failed key list never
triggers setup.

Ignoring or postponing the card pauses it for 30 days, until another explicit
sign-in. A permanent dismissal applies in that browser and leaves profile
settings available. When the card appears, the mobile install banner waits
until the next visit.

The user website and its installed PWA share one WebAuthn relying party.
`Passkeys:Origin` is the exact HTTPS origin of the frontend, by default
`https://fooddiary.club`. The server derives the relying party ID from that
origin and verifies the signed origin against it. Changing the domain can
make existing keys unavailable. Use `http://localhost` with a local port when
`Passkeys:AllowLocalhost` is enabled in development. Keep it disabled in
production. API instances must share the existing Data Protection key ring.

Apply the `PersistWebPasskeys` migration before enabling the new API and
publishing the client. The API requires user verification and discoverable
credentials. It binds enrollment options to the current account and session.
Each protected set of options expires after five minutes and its database ID
can produce only one successful result. There are ten slots per account.
Revocation prevents future sign-ins with that key. It does not sign out
existing sessions or erase the credential from the device's password manager.
Use **Active sessions** separately to sign out a lost device.

Keep a working alternative sign-in method. If passkeys are unavailable,
existing users can continue with their previously linked login methods.
A valid session does not prompt for a passkey when the PWA is reopened.

## Sign-in and restoration

1. The password, Google, passkey, account restore, password reset or browser
   Telegram flow verifies the user's proof and issues an internal Identity
   authentication result.
2. `AuthenticationTokenService` selects browser, admin-browser or bearer issuance
   from the server-created client context. Browser issuance creates the opaque
   session directly, without constructing an access/refresh JWT pair. The HTTP
   filter only writes its cookie and public metadata. The credential is a session
   GUID plus a random 256-bit secret; only its SHA-256 hash is stored. Replacing a
   cookie revokes its previous proven session, preserving other devices. The
   former JWT conversion path remains an internal compatibility adapter.
3. The JSON response contains `user`, `roles`, `sessionId` and `rememberMe`.
   `accessToken` and `refreshToken` are absent for ordinary browsers.
4. On reload, `POST /api/v1/auth/session` proves the cookie and returns fresh
   metadata. The frontend does not trust stored role or identity hints as proof.
   A changed session or user invalidates a running tab rather than rebinding it.

An ordinary website probe without an authentication cookie returns `204 No Content`
with no credentials or metadata, allowing guest startup without a browser network
error. The client completes initialization as a guest. Invalid, expired and revoked
cookies still return `401`; admin, Telegram, impersonation, explicit session
selectors and alternate-scheme cookie diagnostics retain their existing checks.
The previous-session marker cannot authenticate a guest. Protected APIs continue
to require authentication. Only an explicit `204`, never an empty `200` metadata
response or a temporary server failure, completes anonymous initialization.

Each authenticated request verifies the secret, active registry record, expiry,
current account and security version. Restoration may synchronize a changed
security version after reading the current principal. Critical operations that
revoke sessions cannot be bypassed by restoration.

Ordinary authentication reads a no-tracking session-proof projection and a
Users-owned scalar principal projection. It does not hydrate the User aggregate,
password or profile. The principal query returns current roles, account/security
state and trial dates in one SQL statement. Full sign-in and restoration reuse
the same Users domain privilege policy, including exact trial boundaries and
access-ticket caps. There is no principal cache. The real PostgreSQL session-list
regression measures four SELECTs: two authentication reads plus the endpoint's
current-session guard and list projection (previously five SELECTs).

The main site requests a persistent session by default for password, email code,
passkey and Facebook sign-ins and for account restoration. Google and Telegram
also use persistent sessions for ordinary browser sign-ins. The sign-in forms
have no remember-me checkbox. A password sign-in for an admin handoff keeps
its previous session-only default. The separate admin session rules still apply.

A remembered session starts with a 90-day lifetime and a persistent cookie.
A non-remembered session starts with a 30-day lifetime and a browser session
cookie (browser session restoration settings can preserve such cookies).

`POST /api/v1/auth/session?rememberMe=true` can make an existing ordinary browser
session persistent after PWA installation or at its first standalone startup.
The existing cookie must still prove a live session. An atomic owner update checks
the credential hash, owner, current security version, expiry, revocation and
persisted renewal eligibility before setting remember-me. Promotion retains the
same credential and current deadline; later sliding renewal uses the remembered
lifetime. A stale renewal compares remembered state as well as expiry, so it
cannot overwrite a concurrent promotion with a session-only cookie. Admin and
impersonation contexts cannot gain persistence or a longer lifetime through this
flag. Missing, expired and revoked credentials still require authentication.

An independent persistent HttpOnly cookie, `fooddiary.browser.previous` (or
`fooddiary.admin.previous`), remembers the last issued session for that browser
profile for 365 days. HTTPS applies the same `__Host-` prefix and host-only scope.
Its session ID is protected with a time-limited, realm-specific Data Protection
purpose using the host's existing key ring. The marker cannot authenticate or
restore a session. After a fresh successful sign-in, Identity revokes the marked
session for the authenticated account within the login transaction, then issues
a new marker. This still works when the ordinary authentication cookie was lost.
Successful restoration backfills the marker for existing installations without
renewing a nonrenewed authentication cookie. Logout leaves the marker available;
its session has already been revoked.

The marker is scoped to a browser profile, with separate purposes for the website
and admin UI. User-Agent and IP address are display/audit metadata, not device
identity. Clearing all site cookies or using a new private profile removes the
association. Historic orphaned sessions without retained proof cannot safely be
assigned to one of several identical browsers; use the explicit session-revocation
controls to remove them. Revoked and expired records disappear from the active
list immediately and retain the existing database retention policy.

When at most seven days remain, successful `POST /auth/session` restoration can
atomically extend expiry by another 30/90 days. There is no absolute maximum
lifetime by default (`BrowserSessions.AbsoluteLifetimeDays` is null): continued
activity can preserve the session for years. An inactive session still expires
at its current deadline, and revoked sessions cannot renew. Configure the renewal
window in `BrowserSessions`; an absolute cap is available only as an explicit
operator policy override. With an unlimited policy, a stolen credential can also
remain renewable until it is revoked; HttpOnly/HTTPS, CSRF protection and session
revocation remain necessary.
Renewal is batched inside its window, rather than updating the deadline on every
request; the remaining idle time is therefore measured from the last renewal.
Remembered cookie expiry is renewed with the same credential; ordinary cookies
remain nonpersistent. The secret is not rotated. Concurrent restoration uses
compare-and-set plus a fresh proof check, never a stale tracked save over logout.
The eligibility flag is persisted separately: admin and unclassified sessions
cannot acquire renewal from a client header. The renewal migration enables known
existing ordinary browser providers; token sessions and admin SSO remain fixed.

Angular checks a known ordinary session on pointer/keyboard activity or becoming
visible, at most hourly. It does not keep an unused background PWA alive. Startup
restoration also renews when eligible. Restoration shares the sign-in/logout
cookie queue and Web Lock, pins the known public session selector, and discards
requests whose local identity changed while queued. Restoration has a 30-second
request timeout so an unavailable API cannot indefinitely hold
the cookie queue ahead of a new sign-in or logout. Automatic activity renewal
does not apply to Telegram bearer or impersonation contexts. No new wire fields
or endpoint are required. A deleted browser cookie still requires sign-in, and
expired or revoked sessions cannot be revived by restoration.
Ordinary authorized HTTP activity updates the displayed last-active time at most
once per five minutes. Its atomic update checks owner, proof, security version,
revocation, expiry and the prior activity cutoff. Concurrent requests cannot
repeatedly touch the row or save stale tracked state over logout. Activity does
not rotate the proof or extend expiry; renewal occurs only through restoration.
Computer, phone and separate
browser profiles get separate records. Tabs in one browser share the ordinary
cookie. Logout revokes the selected record; the session-management endpoints can
revoke another device or all other sessions.

## Active sessions in the profile

`GET /api/v1/auth/sessions` lists interactive sign-ins. The database query
excludes both historical and new `telegram-bot` grants before sorting and paging.
Unknown providers remain visible. Each row keeps its own ID and revocation
action, even when several user agents match. The profile shows the original
`createdAtUtc` and the latest recorded `lastActiveAtUtc` in the device's time zone.

The additive `sessionKind` field describes the sign-in context independently
of `authProvider`. A confirmed administrative session or legacy `admin-sso`
record is `admin`. Other browser sessions, including installed PWAs and Telegram
website sign-ins, are `browser`. The Mini App is the only interactive bearer
client. Its sessions with a known login provider are `telegram-mini-app`, even
for password sign-in. Unclassified records are `other`.
The classification is for display only. Authorization still checks current
permissions, expiry and revocation.

Each Telegram bot authorization issues only an access token. Its registry entry
expires at the token's actual expiry, including any shorter account limit.
It supports immediate revocation through the same session checks as other
bearer tokens. No refresh credential is issued or retained. Refresh requests
for historical bot grants are rejected. The normal retention job removes
expired records. No change to existing browser cookies or device links is needed.

`UserSessionCleanupJob` dispatches Identity's `CleanupSessionsCommand`. By default,
records remain for 30 days after revocation or expiration, then daily cleanup
deletes up to 20 independently committed batches of 500 records. Legacy rows
without explicit expiry use the same configured regular/remembered lifetime as
access checks. Active and recently terminated records remain; deleting a revoked
record cannot restore access. The job has cancellation, retries, concurrency
exclusion and the shared execution observer. Configure it with `UserSessionCleanup`.

## Temporary failures and logout recovery

Session restoration and logout have separate rate policies (default 120 and 30
requests per minute), independent of credential sign-in limits. A restore 401/403
rejects the session; network, 429 and server failures leave recovery retryable.
The protected route waits and the UI offers retry, respecting numeric Retry-After.

The admin app exposes the same temporary-unavailable state on its unauthorized
page, with retry back to the requested route. It retains known public metadata
while unavailable but does not treat that metadata as a successful permission
check. Restorations are coalesced, time out after 30 seconds and pin the current
public session ID. A late restoration or protected-request rejection cannot
replace a newer SSO selection. The dietologist guard also waits for restoration.

Logout clears local identity immediately and records pending intent containing
only public session/context selectors and transport. With available browser
storage, this intent survives reload and prevents implicit cookie restoration
until logout is confirmed or the server proves a replacement session. Website
and Mini App intents have separate local-storage keys; impersonation intent is
tab-scoped. Requests pin the original selectors, and late results cannot change
a fresh login. Failed server revocation retains the cookie so it can be retried;
the server expires it only after a successful logout result. A browser cannot
confirm remote revocation while the API is unreachable.

## HTTP boundary

- HTTP development uses `fooddiary.browser` and `fooddiary.admin`. HTTPS uses
  `__Host-fooddiary.browser` and `__Host-fooddiary.admin`: Secure, HttpOnly,
  Path `/`, no Domain, SameSite Lax. Trusted proxy headers must identify HTTPS.
- `X-FoodDiary-Client` selects `web`, `admin` or explicit `telegram` transport.
  Admin API paths always select the admin cookie.
- Unsafe browser/auth-entry requests require `X-Requested-With: XMLHttpRequest`.
  A supplied Origin must match the API origin or an exact configured CORS origin.
  Production admin cookie requests require the same origin. This depends on
  keeping credentialed CORS restricted to trusted application origins.
- `X-FoodDiary-Session` is a public expected-session GUID. A mismatch is rejected,
  including on anonymous logout, before a stale tab can affect a replacement
  session. It is not an authentication credential.
- Explicit bearer and impersonation selectors never fall back to ordinary cookie
  authentication. External presigned storage requests do not acquire app headers.
- Browser login/logout operations remain serialized through the frontend cookie
  queue and Web Locks where supported. The server enforces expected-session
  checks independently of cross-tab invalidation hints.
- Explicit Mini App logout validates the expected session against the signed
  refresh proof, independently of any ordinary website cookie. Missing proof is
  not acknowledged as a replaced session; a mismatch cannot clear the new cookie.

Normal browser credentials cannot mint JWTs through `/auth/refresh`. Conversion
replaces the stored refresh proof and refresh handling rejects browser records.
Legacy stored browser tokens are discarded on startup.

## Admin and impersonation

Admin SSO issues its own opaque cookie and leaves the main site's cookie intact.
The admin app restores that cookie before requesting SSO from the diary. SSO
requires a password or Google sign-in from the past 15 minutes. If the diary
cannot issue a code, the admin app accepts the administrator's password or an
already linked Google account and sets only the admin cookie. An existing
admin grant cannot be used as the diary confirmation for another SSO handoff.
Google sign-in on the admin site requires `https://admin.fooddiary.club` in
the existing OAuth client's Authorized JavaScript origins.
Direct issuance uses the configured access-token lifetime and the current account
access cap; the ordinary 30/90-day browser-session lifetime does not extend
administrator access. The compatibility converter still caps its session by the
original internal SSO access ticket.
The production admin Nginx host proxies `/api/`; the admin SDK uses that origin.

An impersonation exchange returns only `contextId`. Its random credential lives
in a separate HttpOnly cookie per context. The JWT is protected with ASP.NET Data
Protection and stored in `IDistributedCache` under the context and credential
hash. API replicas need shared cache and Data Protection keys. Missing cache,
expiry or an invalid context fails closed. `sessionStorage` holds only the public
selector; `X-FoodDiary-Context` and the hub `fd_context` query choose that context.
Two support tabs can target different users without replacing the main account.
Logout removes only the selected impersonation context. Existing Admin actor,
originating-session and security-version checks still apply to every request.

SignalR negotiates with cookies and an optional context selector. Authentication
expiry remains bounded by the configured access-token connection lifetime,
registry expiry and account access cap. `SessionSecurityHubFilter` additionally
rechecks every open connection every 15 seconds, with a five-second verification
deadline and an independent persistence scope. Rejection or unavailable security
state aborts the connection even if the client invokes no hub methods. Checks
include the originating administrator/session for impersonation. Disconnect
releases the monitor; reconnect authenticates again. This works against shared
database state on each API replica and does not provide a SignalR backplane.

## Telegram

Bot-secret authentication still returns a bearer JWT for server operations.
Explicit Mini App authentication requests with `X-FoodDiary-Client: telegram`
retain the existing refresh-cookie protocol and return an access JWT held only
in frontend memory. This includes fresh password/provider proofs used inside the
Mini App. Protected requests in this mode never fall back to the website cookie
when their bearer is missing. Browser Telegram OIDC without that mode produces an
ordinary browser session. A client header alone never replaces Telegram proof.

Mini App browser binding and third-party cookie requirements are unchanged.
On a fresh Mini App launch, anonymous users are routed to the Telegram entry
with the launch fragment intact. A newly verified `login` intent completes
automatically for an already linked account. Registration, linking and restored
tickets retain their explicit actions. Ordinary website visits and OIDC callbacks
keep their existing flows.

A tab-scoped public marker preserves the Telegram transport after SPA navigation
and reload; the marker never authenticates a request. Explicit logout suppresses
automatic sign-in for that launch, including reloads, using a SHA-256 digest of
the launch proof in session storage. The application does not persist the proof
for this purpose. A newly opened launch with different proof can sign in again.
Pending logout and session-recovery failures take precedence over automatic
sign-in. Rejection of a fresh Mini App proof does not trigger session refresh.

Local integration tests cannot establish Telegram Web, iOS or Android cookie
compatibility; those device flows require the Telegram test stand.

## Release and rollback

Apply `20261025190554_AddBrowserSessions` before enabling the new API. It adds a
nullable `BrowserSecurityVersion` to the existing session table; it does not
rewrite existing sessions or create another store.

Apply `20261026035544_EnableBrowserSessionRenewal` before publishing the renewal
API. It adds a nonnullable eligibility flag with a false default and enables only
unrevoked, unexpired, recognized ordinary browser records. It preserves their
credential hashes and existing expiry; actual extension requires a later proven
restoration. Unknown records retain fixed expiry until a new sign-in.

Publish matching API and user/admin bundles plus the admin API proxy. Check login, reload, independent
devices, scoped logout, admin SSO, isolated impersonation and bot authentication.
Publish the main site's generated CSP metadata, SSR script-hash manifest and
finalized `ngsw.json` from the same build; see [script CSP](../frontend/SCRIPT_CSP.md).
API replicas must use the same session lifetime policy.

Do not log cookies, credentials, cached JWTs or authentication request bodies.
The new mediator request models redact credentials from JSON and ToString.
Public selectors and response metadata must not be treated as proof.

Rollback to the former browser protocol requires reauthentication. Existing
opaque records deliberately cannot be converted back into usable refresh JWTs.
Keep the nullable column until rollback is complete; normal database backups and
the prior release artifacts remain the recovery mechanism. No production
migration or deployment is performed by implementing this change.

## Verification boundaries

`SessionReplicaPersistenceApiTests` exercises independent API hosts against real
PostgreSQL. Ordinary credentials survive host disposal and a different Data
Protection application name, while revocation reaches another replica. A second
scenario uses real Redis and a shared file key ring to restore a protected
support context after restart, consume an SSO code once across replicas and
remove only the selected support context.

The client and admin `e2e/*-smoke/auth-recovery.spec.ts` scenarios cover transient
restoration, keyboard retry, Russian narrow-screen rendering, pending logout on
reload and replacement-account sign-in in another tab. Typed API fixtures prove
rendered client behavior; they do not substitute for the PostgreSQL HTTP tests.
An owned Chrome run also checks an actual older Service Worker upgrading to the
current build and verifies that API responses are absent from its caches.

These checks do not establish installed iOS/Android PWA lifecycle behavior,
Telegram embedded-cookie support, live Google/Paddle flows or the deployed
proxy/key-ring/Redis configuration. Verify those on the intended release stand.
