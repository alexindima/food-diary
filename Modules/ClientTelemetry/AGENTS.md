# Client telemetry

Own the HTTP endpoint for browser telemetry, request validation, route normalization,
Web Vitals and sanitized client diagnostics in `Presentation`. Web.Api registers the assembly
and configures rate limits and exporters. Keep the endpoint available to anonymous
clients and in the internal SDK view only. Do not log raw payloads, URLs or stacks.

Use `Fasting.Contracts.Telemetry` for supported fasting event names and the command.
Dispatch only authenticated, supported fasting actions. Fasting owns the handler,
persistence, summaries and retention. Other accepted events only produce logs.

Run the module Presentation tests, central Presentation tests, and Web API integration
tests for observability, fasting and OpenAPI export when changing this boundary.
