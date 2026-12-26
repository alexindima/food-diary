# Cross-module use cases through owner requests

Admin, Ai, Billing and BodyMetrics use owner Contracts requests for the migrated cross-module business operations. Consumer Application projects dispatch through ISender; each operation is implemented by an owner Application handler. No consumer references the supplying Application implementation.

## Migrated operations

| Owner | Operations | Scope |
| --- | ---: | --- |
| BodyMetrics | 6 | Weight and waist entries, latest entry and summaries |
| Ai | 6 | Prompt templates/revisions, prompt mutation, usage and completed recognition |
| Lessons | 5 | Administrative list, create, update, delete and import |
| Gamification | 3 | Achievement definition list, create and update |
| ContentReports | 4 | Administrative list/count, review and dismiss |
| Identity | 5 | Email templates/revisions/mutation and login events/device summary |
| Users | 13 | Administrative user operations, billing profiles, trial, premium roles and access |
| Marketing | 1 | Premium conversion recording |

The table records the original 43 operations. [AiPromptTemplates](../../Modules/AiPromptTemplates/AGENTS.md) now owns the prompt template, revision and edit requests listed under Ai. Ai retains usage, completed recognition, scenarios, previews and test runs. [EmailTemplates](../../Modules/EmailTemplates/AGENTS.md) owns the email template requests listed under Identity. Login events and device summaries remain in Identity.

Admin authorization and response shaping remain at the existing entrypoints. Dashboard, Statistics, WeeklyCheckIn and Tdee consume BodyMetrics requests. Meals consumes the completed-recognition request, including owner, completion and result-completeness checks.

Billing references Marketing.Contracts for RecordPremiumConversionCommand. Marketing no longer implements a Billing-owned conversion port or references Billing.Contracts. Billing sends `ResolveEmailTemplateQuery` directly for cancellation confirmations and stages the rendered email through the shared outbox in its per-user transaction.

## Transaction and validation ownership

The migrated owner commands stage writes using IRequest<T>. They do not implement the automatic transactional-command marker: the existing outer use case still owns SaveChanges, rollback and post-commit work. Background workflows with independent per-item commits retain those boundaries. Do not add ICommand<T> mechanically to these nested requests.

AiPromptTemplates and EmailTemplates handlers normalize prompt and email templates respectively and validate supported languages. Existing errors, user scoping, date ranges, ordering, cancellation and idempotency remain part of the contract. Mediator dispatch by itself grants no authorization.

Technical ports remain appropriate for repositories, provider adapters, mail delivery, token issuance and narrowly scoped profile/access capabilities. This migration does not ban all interfaces or move those capabilities into unrelated business modules.

Module-operation telemetry recognizes both legacy Application assemblies and canonical module Application/Contracts assemblies. Moving a request to Contracts must not relabel the operation as Other; payloads remain excluded from metric tags.

## Regression protection

`CrossModuleRequestBoundaryTests` checks the reviewed Contracts assemblies for service interfaces, verifies request and handler pairs, and protects caller-owned commit semantics. Existing dependency-matrix, aggregate-boundary and ownership tests cover the changed graph and source locations.

OwnerRequestTransactionTests exercises real mediator dispatch with the transaction pipeline for success and failure of an outer command. `SharedAiContextIntegrationTests` verifies prompt save and rollback on PostgreSQL. `SharedBillingContextIntegrationTests` verifies that an outbox write rolls back with a failed confirmation and that retry commits exactly one message. Existing consumer tests dispatch to the actual relocated handlers where appropriate; focused mocks match request values.

Tests are executed as one consolidated batch after implementation and compilation, without rebuilding for each test project. Execution receipts are recorded separately from this design description.

## Owner-query projection follow-up

Users public requests now use the owner-qualified legacy namespaces `FoodDiary.Application.Abstractions.Users.Commands` and `.Queries`. Consumers and exact exported-type guards move together; this is a coordinated backend rebuild with no HTTP or schema change. The dependency manifest records Billing consuming Marketing's conversion request; Marketing has no reverse Billing dependency.

The owner handler migration retains the read-model boundary: Users billing queries read persisted scalar profiles, access queries use the existing persisted access service, Identity login queries use the composed query port, and Gamification administration reads project definitions and award counts in the adapter. Commands still use owner aggregates. Missing, inactive and deleted billing profiles follow the existing persisted lookup predicate and return `Authentication.InvalidToken`; an earlier mock returning a deleted aggregate did not reproduce that SQL predicate. Unsaved tracked account mutations are not substituted for persisted query state.
