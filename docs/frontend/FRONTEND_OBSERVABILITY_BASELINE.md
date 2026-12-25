# Frontend Observability Baseline

Date: 2026-04-03
Scope: SPA client observability baseline

## Current Collection Path

Frontend telemetry is sent to:

- `POST /api/v1/logs`

The ClientTelemetry Presentation module accepts anonymous requests and applies the
same validation to authenticated requests. Only supported fasting actions from
authenticated users dispatch a recording command to Fasting. Other accepted events
produce structured logs only.

The initial payload categories are:

- `client_error`
- `route_timing`
- `http_request`
- `web_vital`

The baseline is enabled through frontend environment config:

- local: `enableClientObservability: false`
- staging/prod: `enableClientObservability: true`

## What Is Collected

### Client exceptions

- unhandled global Angular errors through `GlobalErrorHandler`
- message
- stack when available
- current location
- build version

### Route timings

- router navigation duration
- outcome: `success`, `cancelled`, or `error`
- resolved route

### API request telemetry

- HTTP method
- normalized API path
- status code
- duration
- outcome: `success`, `client_error`, `server_error`, `network_error`

### Web vitals baseline

Initial baseline:

- `ttfb`
- `fcp`
- `lcp`

This is intentionally small. It is meant to provide an initial production signal without adding a noisy client analytics layer.

## Operational Use

Use this baseline to answer:

- are client crashes happening after a deploy?
- did route transitions become materially slower?
- did API failures spike from the browser perspective even when backend availability looks normal?
- did core page-load vitals regress after a frontend rollout?

## Next Likely Follow-Ups

- add admin-app coverage to the same telemetry path
- aggregate client events into dedicated backend metrics if volume justifies it
- add CLS or INP only if the simpler baseline proves useful and stable

## Production log/dashboard contract

`ClientTelemetryHttpProcessor` emits `Client telemetry event <category>/<name>.
Outcome=...`; Promtail must accept the period delimiter and retain the bounded
`client_telemetry_category` label. The supported categories are `client_error`,
`route_timing`, `http_request` and `web_vital`. A fixture regression protects the
current emitter format in `infra/observability/test_observability.py`.

Product Usage and Frontend Reliability queries also parse the category from
historical lines so earlier events without indexed category labels remain
visible. Reliability panels group errors, navigation latency and vitals by the
logged build version. Navigation counts describe observed events, not unique
users or sessions. Missing samples must not be presented as a healthy zero.

## Safe client error diagnostics

For `client_error/global-error`, the existing telemetry endpoint additionally
logs `ErrorType`, `ErrorCode`, `ErrorReason` and `ErrorStack` alongside
`BuildVersion`. The server treats the anonymous payload as untrusted regardless
of client-side redaction. It retains only known JavaScript error types, a leading
Angular `NG` code, fixed reason categories and at most eight compiled stack
coordinates from the first 1,024 stack characters. Unknown values become
`unknown` or null; arbitrary messages and stack text are never logged.

Frames retain only `main`, `chunk`, `polyfills` or `scripts` asset names with
Angular's eight-character base32 build hash, line and column. Function names,
origins, paths, query values, fragments, local files and unsupported frames are
discarded. Error build versions must be 40 hexadecimal characters. Message,
stack and details are not added to metric labels or Loki indexed labels.

Use the originating build revision and its matching release assets/source maps
to resolve the retained coordinates to TypeScript. Do not use current source
maps for an older build. An empty stack means no supported frame survived;
it does not mean the error had no stack. These events remain anonymous client
reports rather than proof of a server defect. Earlier events without these
diagnostics cannot be reconstructed from their retained metadata.
