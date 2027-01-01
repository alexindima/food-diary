# FoodDiary.MailRelay

`FoodDiary.MailRelay` is FoodDiary's internal outbound email relay.

It accepts internal send requests over HTTP, persists them to PostgreSQL, writes transactional outbox records, publishes due message ids to RabbitMQ, and delivers them through a configured mail transport.

## Current Responsibilities

- `Services/MailRelay/FoodDiary.MailRelay.WebApi`: host, config, Docker runtime, health checks, top-level composition.
- `Services/MailRelay/FoodDiary.MailRelay.Domain`: relay domain concepts and rules as they are extracted from application/infrastructure flows.
- `Services/MailRelay/FoodDiary.MailRelay.Presentation`: HTTP endpoints, internal request authorization, provider webhook adapters.
- `Services/MailRelay/FoodDiary.MailRelay.Application`: relay use cases, application models, queue/delivery abstractions, processing coordination.
- `Services/MailRelay/FoodDiary.MailRelay.Infrastructure`: PostgreSQL queue state, transactional outbox, RabbitMQ, delivery transports, DKIM, telemetry registration.

## Runtime Responsibilities

- accept authenticated internal relay requests
- persist outbound email jobs
- persist outbox messages transactionally with queued email state
- publish queued jobs to RabbitMQ
- use publisher confirms for broker publishes
- use main/retry/dead-letter RabbitMQ topology
- consume queued jobs from RabbitMQ
- retry failed deliveries by scheduling new transactional outbox records with PostgreSQL backoff
- optionally DKIM-sign outgoing mail before delivery
- deliver either through upstream SMTP submission or experimental direct-to-MX SMTP
- expose health and queue diagnostics endpoints

## Current Non-Goals

- inbox placement guarantees
- marketing-mail orchestration

## Messaging Semantics

- PostgreSQL remains the source of truth for delivery state
- SMTP delivery is explicitly **at least once**, not exactly once. After a
  remote server accepts a message, MailRelay finalizes PostgreSQL state without
  propagating host-shutdown cancellation. A process crash inside the unavoidable
  SMTP/database commit gap may retry the message with the same deterministic
  `Message-Id`; this favors delivery over silent loss and lets downstream mail
  systems correlate or deduplicate rare repeats.
- `mailrelay_outbox_messages` provides transactional publish handoff to RabbitMQ
- RabbitMQ drives near-real-time processing
- failed attempts schedule the next RabbitMQ publish through the outbox at the same `available_at_utc` used by queue state
- PostgreSQL polling is required with the RabbitMQ backend and delivers during broker disruptions, including at startup
- RabbitMQ topology bootstrap and reconnect run in the background; HTTP intake and PostgreSQL delivery do not wait for the broker
- readiness checks the authoritative PostgreSQL store; broker outages are visible in worker diagnostics without rejecting durable HTTP intake

## Main Endpoints

- `POST /api/email/send`
- `GET /health`
- `GET /health/ready`
- `GET /api/email/queue/stats`
- `GET /api/email/messages/{id}`
- `GET /api/email/suppressions`
- `GET /api/email/events`
- `POST /api/email/suppressions`
- `POST /api/email/events`
- `POST /api/email/providers/aws-ses/sns`
- `POST /api/email/providers/mailgun/events`
- `DELETE /api/email/suppressions/{email}`

## Configuration

- `ConnectionStrings__DefaultConnection`
- `MailRelay__RequireApiKey`
- `MailRelay__ApiKey`
- `MailRelay__RequireMailgunWebhookSignature`: absent or `false` disables Mailgun ingestion; set to `true` to enable it with mandatory signature verification
- `MailRelay__MailgunWebhookSigningKey` (required only when Mailgun ingestion is enabled)
- `MailRelay__RequireAwsSesSnsSignature`
- `MailRelay__ExpectedAwsSesSnsTopicArn` (required when AWS SNS signature verification is enabled)
- `MailRelayQueue__*`
- `MailRelayBroker__*`
- `MailRelayDelivery__Mode`: `SmtpSubmission` or `DirectMx`
- `RelaySmtp__*`
- `DirectMx__*`
- `MailRelayDkim__*`
- `OpenTelemetry__Otlp__Endpoint`

Provider webhook routes also require the internal relay API key. Exposing one to an external provider therefore requires an explicit trusted ingress that injects `X-Relay-Api-Key`; the production nginx configuration does not publish MailRelay directly.

MailRelay should use its own PostgreSQL database. The local default is `fooddiary_mailrelay`; in Docker Compose it runs against the separate `mailrelay-postgres` service and `mailrelay-postgres-data` volume.

## Containers And Deploy

- `rabbitmq` runs as a separate infrastructure container
- `mailrelay-postgres` runs as the relay's separate PostgreSQL container
- `mailrelay-db-init` runs `Services/MailRelay/FoodDiary.MailRelay.Initializer` to create or update the relay schema before the app starts
- `mail-relay` runs as a separate application container built from `Services/MailRelay/FoodDiary.MailRelay.WebApi/Dockerfile`
- `api` calls `mail-relay` through `MailRelayClient__BaseUrl`
- production deploy must build and push the `mailrelay-initializer` and `mail-relay` images and run `mailrelay-db-init` before starting `mail-relay`
- `mail-relay` can start while RabbitMQ is unavailable; the primary API starts independently of both mail containers and retains pending mail in its email outbox

## Build And Run

```powershell
dotnet build Services/MailRelay/FoodDiary.MailRelay.WebApi/FoodDiary.MailRelay.WebApi.csproj
dotnet run --project Services/MailRelay/FoodDiary.MailRelay.WebApi
dotnet run --project Services/MailRelay/FoodDiary.MailRelay.Initializer -- status
dotnet run --project Services/MailRelay/FoodDiary.MailRelay.Initializer -- update
```

For local development, keep the database connection string in WebApi user secrets:

```powershell
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Database=fooddiary_mailrelay;Username=postgres;Password=...;GSS Encryption Mode=Disable" --project Services/MailRelay/FoodDiary.MailRelay.WebApi
```

The project launch profile sets `Development`, so `dotnet run --project Services/MailRelay/FoodDiary.MailRelay.WebApi` reads user secrets. If running the built `.exe` directly from `bin`, set `ASPNETCORE_ENVIRONMENT=Development` or pass the connection string through environment variables.

## Direct-To-MX

`MailRelayDelivery__Mode=DirectMx` makes the relay resolve recipient MX records and deliver directly to port 25 with opportunistic STARTTLS.

This is useful for experiments, but it is not equivalent to a production-grade mail server. Real delivery still depends on an unblocked outbound port 25, static sending IP, matching PTR/rDNS, SPF, DKIM, DMARC, and sender reputation. Consumer mailbox providers can reject or spam-folder mail from residential or low-reputation IPs even when the SMTP transaction succeeds.

For operator-facing setup guidance in Russian, see `README.ru.md`.
