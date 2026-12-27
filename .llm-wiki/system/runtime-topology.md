---
id: system.runtime-topology
kind: system
status: current
sources:
  - .llm-wiki/tools/Build-LlmWikiRuntimeTopology.ps1
  - .llm-wiki/tools/Find-LlmWikiRuntimeTopology.ps1
  - .llm-wiki/generated/runtime-topology.json
  - docker-compose.yml
  - Modules/Billing/Presentation/Controllers/BillingWebhookController.cs
  - Modules/Billing/Application/Commands/ProcessBillingWebhookInbox/ProcessBillingWebhookInboxCommandHandler.cs
  - Modules/Billing/Application/Commands/ProcessBillingWebhook/BillingWebhookEventProcessor.cs
  - Modules/Billing/Infrastructure/Persistence/EfBillingTransactionRunner.cs
  - Modules/Billing/Application/Services/BillingSubscriptionActivation.cs
  - Modules/Users/Application/Services/UserPremiumActivationService.cs
  - Modules/Billing/Infrastructure/Persistence/BillingWebhookEventRepository.cs
  - FoodDiary.JobManager/Services/RecurringJobsHostedService.cs
  - FoodDiary.JobManager/Services/WeeklyNutritionAnalysisProcessingJob.cs
  - FoodDiary.JobManager/Services/WeeklyNutritionAnalysisNotificationJob.cs
  - Modules/WeeklyCheckIn/Application/Services/WeeklyAnalysisScheduler.cs
  - Modules/WeeklyCheckIn/Application/Services/WeeklyAnalysisProcessor.cs
  - Modules/WeeklyCheckIn/Infrastructure/Persistence/WeeklyAnalysisStore.cs
  - Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/PersistenceRepositoryCoverageIntegrationTests.Billing.cs
---

# Runtime Topology

The generated topology inventories Docker Compose services, hosted workers,
typed or direct `HttpClient` consumers, webhook-related types, and recurring job
registrations. Compose records include declared ports, profiles, networks,
environment-key names, mounts, dependencies, and selected container-hardening
flags. Webhook and outbound-network records include inferred security signals.

Every record distinguishes repository declarations or code inference from
runtime proof. The topology cannot establish effective production exposure,
cloud IAM or database grants, DNS answers at connect time, proxy/redirect
behavior, certificate validation, or webhook replay/idempotency. Deployed
topology, provider dashboards, runtime probes, and environment-specific
infrastructure remain authoritative.

## Weekly nutrition analysis

JobManager registers three UTC Hangfire ticks. The `WeeklyNutritionAnalysis`
configuration section controls them independently. Set `EnabledFromUtc` to the
rollout instant before enabling generation. All three switches default to off.

- `SchedulerEnabled` scans earned periods every five minutes. Paid reports
  receive stable Monday slots between 06:00 and 09:00 in the saved time zone.
  Trial reports become eligible at the original trial expiry.
- `ProcessingEnabled` drains due reports every minute. PostgreSQL admits up to
  three active leases across hosts. Each transfer and completion checks the
  attempt. Inspect the quota reservation before resolving `ambiguous_charge`.
  Replaying a paid provider call can incur a second charge.
- `NotificationEnabled` polls completed reports every five minutes. A non-null
  `NextAttemptAtUtc` on a completed report means an in-app notice is pending.
  Publication clears that timestamp in the notification transaction. Retrying
  delivery never schedules generation. This worker currently leaves push off.

See [ADR 0069](../../docs/adr/0069-weekly-ai-nutrition-analysis.md) for ownership,
consent and trial overlap rules.

## Account activation and subscription access

When investigating paid access after account restoration, follow
`UserPremiumActivationService` into `BillingSubscriptionActivation`.
The activation transaction takes the payment lock and reconciles the role and
its expiry before session issuance. An already processed webhook can return
success without repeating that work.

## Billing webhook replay path

A provider event can acquire a payment association while the inbox is being
processed. Its application lock key may change from the event to the user.
Every transition first takes that key and then uses
`BillingWebhookEventRepository.GetByIdForUpdateAsync` to lock and reread the
same database row. Check eligibility only after both locks, including when
recording a failure or reconciling an existing payment.
A failed event at ten attempts has no next attempt. Check the
[reconciliation procedure](../../docs/architecture/ai-development-reliability.md#background-delivery-and-recovery)
and [queue monitoring](../../infra/observability/README.md) before retrying.
Telegram cancellation confirmations with an outstanding dispatch require
review even if the scheduler itself is healthy.

For billing replay or idempotency work, trace the complete path instead of
stopping at the HTTP handler:

`BillingWebhookController` -> `ProcessBillingWebhookCommandHandler` -> queued
`BillingWebhookEvent` -> `RecurringJobIds.BillingWebhookInbox` ->
`ProcessBillingWebhookInboxCommandHandler` -> `ProcessQueuedBillingWebhookCommandHandler` ->
`BillingWebhookEventProcessor` ->
`EfBillingTransactionRunner` -> PostgreSQL unique constraints for provider event
and external payment identifiers.

Check both the application webhook/concurrency tests and the provider-backed
transaction-runner tests. A recognized `DbUpdateException` rolls back the
database transaction but does not reset EF tracking state by itself; verify that
the runner clears rejected tracked mutations before any follow-up transaction
reattaches and persists the inbox completion.
