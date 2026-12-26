# Ai module guidelines

Own repositories, the provider-specific preview renderer and complete module DI. Central Infrastructure references PersistenceModel only; runtime adapters use AiDbContext. The central context retains migrations and Users retains purge coordination. Ai purge uses the scoped AiDbContext with live coordinator transaction binding, not independent quota/job contexts. Preserve order 120, jobs before usage, and user scoping; AiQuotaTelemetry owns the quota-orphan metric without a central Infrastructure dependency. Do not alter transaction boundaries, lock order, retry strategy or provider compensation. PersistenceModel is a sibling project. Keep the existing FoodDiary.Infrastructure meter name and fooddiary.ai.quota_orphans instrument; record only positive orphan counts.

Own OpenAI transport/request construction/error metadata/options in Providers. Hosts explicitly call AddAiProvider; use project-and-folder namespaces and the unchanged shared Integrations meter. Shared response-bound helpers remain in Integrations, which must not reference Ai back. No live provider calls during verification.

Shared HTTP bounds, URI validation and integration telemetry are owned by `Shared/FoodDiary.Integrations.Http`. Reference that narrow project directly; provider helpers must not acquire the Billing/mail bridge assembly `FoodDiary.Integrations`.

Recipe text and video downloads use RecipeSourceUrlPolicy from Ai.Application.Abstractions.RecipeImport on every source and redirect target. Preserve public-address checks at connection time, the separate YouTube host allowlist, bounded reads, cancellation and media processing limits.

Usage readers consume IAiUsageQuery directly, implemented by host ReadModel.Composition. Usage is written only by AiQuotaRepository during reconciliation; do not restore the unused standalone usage writer. Hosts register AddReadModelComposition for reporting. Quota and job-store transaction boundaries remain unchanged.

AiDbContext owns usage, quota and recognition records. Independent quota/job contexts receive copied provider options and preserve per-operation contexts, execution strategy, locks and local commits; never bind them to the scoped owner context.

Independent quota/job commits use the provider-only FoodDiary.Persistence.PostgreSql
verification helper (ADR 0054). A confirmed commit returns the originally computed
Reserve/Claim result; unknown outcomes cannot replay those operations. The shared
unit of work and live scoped connection remain outside these transactions.

Declare direct references to AI Domain and Images.Contracts for the entity and image-ID types used here. Register one scoped FoodRecognitionJobStore and map its reader and writer ports to the same instance.

Quota/job options come from
IIndependentModuleContextOptionsFactory, preserving the configured provider and core
extensions. Do not replace them with the scoped context or its live shared connection.
The options factory does not register these per-operation contexts with the shared unit of work.
