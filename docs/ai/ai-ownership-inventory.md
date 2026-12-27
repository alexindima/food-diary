# AI ownership inventory

Ai owns food analysis, prompt previews and tests, usage reporting, quotas and asynchronous recognition. [AiPromptTemplates](../../Modules/AiPromptTemplates/AGENTS.md) owns prompt definitions, supported variables, localized text, activation, history and runtime selection.

The seven sibling projects under `Modules/Ai` are Application, Application.Abstractions, Contracts, Domain, Infrastructure, PersistenceModel and Presentation. Namespaces follow the project filename and relative folders. The Application assembly name remains `FoodDiary.Application.Ai` for existing assembly discovery.

## Boundaries

- Contracts exposes usage reports, prompt scenarios, preview and test requests, and completed recognition reads. Admin and Meals use these requests without access to quota, provider or job-store ports.
- Application.Abstractions owns provider, quota, job-store and repository ports. IAiUsageQuery is implemented by FoodDiary.ReadModel.Composition. AiQuotaRepository writes usage during quota reconciliation; there is no standalone usage writer.
- Application owns command/query handlers, provider/quota orchestration, completed-result validation and background recognition processing. GetUserAiUsageSummary computes its result in the handler. Profile consumers use the existing Users.Contracts IUserAiProfileReadService and UserAiProfileModel directly; no duplicate AI profile adapter or model is needed.
- Domain owns `AiUsage`, token usage values and the food recognition lifecycle and identifiers. `UserId` comes from Users.Domain.Contracts. Keep foreign aggregate navigations out of this model.
- PersistenceModel owns EF mappings and internal quota/job records. Foreign User/ImageAsset relationships, including additional recognition images, are composed centrally by AiCrossModuleRelationships. Preserve indexes, conversions and delete behavior.
- Infrastructure owns AiDbContext, usage persistence, independent quota/job stores, and OpenAI transport under Providers. Shared HTTP bounds and telemetry helpers belong to Shared/FoodDiary.Integrations.Http.
- Presentation owns Controllers, Requests, Responses, Models, Mappings, Hubs, Services and Extensions. FoodRecognitionNotifier publishes invalidation hints; owner-scoped HTTP remains authoritative. Presentation has no direct Domain reference.

## Service decisions

- OpenAiFoodService owns deadlines, consent, prompt/provider calls and quota reconciliation across three operations; retain this workflow.
- ProcessNextFoodRecognitionCommandHandler owns the background claim/vision/nutrition/completion lifecycle. The worker sends its Contracts request through ISender; preserve independent commits and protection against redispatch after uncertain provider outcomes.
- FoodRecognitionResultReader validates ownership, completion and usable results for Meals; retain the public boundary.
- Admin sends `UpsertAiPromptCommand` through AiPromptTemplates.Contracts. AiPromptTemplates validates the expected revision and stages the change. The outer Admin command owns the transaction. Authorization and audit stay at the Admin boundary.
- `OpenAiFoodService` sends `ResolveAiPromptQuery` within the operation deadline unless the caller supplies a test draft. Ai keeps provider request construction, response schemas, image access checks and usage accounting.
- ApplicationAiTelemetry owns shared application instrumentation, not a handler-forwarding service.
- UserAiUsageSummaryReadService and AiUserContextService are retired. Do not reintroduce services solely to forward one handler or copy an identical owner DTO.

## Weekly nutrition analysis

The weekly generation command accepts only the owner, report ID and claimed attempt.
Ai owns the version query, generation and reservation release lookup. The preparation
and lease renewal messages in Ai.Contracts describe the inputs required by Ai.
WeeklyCheckIn handles them against the saved period, consent and fenced attempt.
Only preparation returns diary facts. Renewal checks the pinned versions before
token counting, before generation and before accepting output. Register both
Ai and weekly persistence in the worker. Neither registration schedules work.

AiPromptTemplates owns one English template for both trial and weekly analysis.
The report pins a content fingerprint, schema version and text model at reservation.
The resolver checks the built-in text, active template and bounded English revision history.
Missing revisions and model or schema drift stop generation. The admin preview uses only synthetic data.
Changing its sample language leaves the English template and revision history selected.

Each transfer requires current authorization, including token counting. Reserve up to 5,000 input
and 1,000 output tokens before counting. A trial uses a separate lifetime ledger key for at most
five attempts of the original report. A paid entitlement uses the regular UTC monthly balance.
Count and generation share one schema and one serialized input. Release unused reservations on
preflight failure or definitive rejection. Leave ambiguous delivery pending for orphan accounting.
Settle reported usage, even for a rejected answer. Repeating settlement reuses the same reservation.
The HTTP client returns rate limiting and Retry-After to the worker without an internal retry loop.

The token ceilings are provisional. Before rollout, measure actual input and output usage on approved
synthetic samples. Review Russian and English results against the same facts after model or prompt
changes. Include fully met goals, sparse diaries, mixed food names and attempts to embed instructions.
Structural, script and phrase checks cannot establish semantic accuracy. Keep ordinary statistics
available when validation fails.

## Runtime invariants and verification ownership

AiPromptTemplates joins the caller transaction for template edits. Ai quotas and recognition jobs use independent short transactions with copied provider options. Preserve lock order, retry strategy and commit boundaries.

Provider I/O follows reservation. Success reconciles with an independent five-second persistence token. Failure/cancellation can leave pending state because the provider may have processed the request; do not blindly release it. Preserve orphan charging, idempotency, consent, image access and cancellation semantics.

A vision fallback sends a second paid POST. Only a structured model rejection permits this switch (`model_not_found` on HTTP 400 or 404, or `unsupported_model` on HTTP 400). An ambiguous response, a malformed success body and exhausted rate-limit retries all stop the operation. The existing bounded HTTP 429 retries stay on the same model.

The public recognition ID identifies one job until deletion. A new job with that ID gets a fresh server-generated `ClaimId` when it enters `Running`. The worker must use that exact claim for both checkpoints and completion. Both quota keys include the claim and operation, so a previously completed or interrupted job cannot consume a later attempt's result or collide with its reservations. The claim stays internal to the worker and store.

The Web API, Initializer and JobManager register `AddAiPromptTemplatesModule` alongside `AddAiModule`. The [persistence guide](ai-persistence-boundary.md) describes the separate runtime contexts and shared migration model.

`Modules/Ai/tests` covers recognition, provider requests, usage and the workbench. `Modules/AiPromptTemplates/tests` covers template validation, revisions, cache selection and transaction ownership. Central PostgreSQL suites cover quota concurrency, usage projections, prompt persistence and shared transactions. Web API tests cover routes, snapshots and the workbench. Keep provider calls offline during verification.

Architecture checks protect project layout, namespace alignment, module extraction, dependency references and controller convention discovery. See docs/adr/0038-read-model-composition.md and docs/ai/ai-persistence-boundary.md.

## Admin prompt workbench

The admin catalog exposes four runtime scenarios (`vision`, `text-parse`,
`nutrition`, `product-label`) for English and Russian, including built-in instructions when no
custom template exists. Ai uses `AiPromptCatalog` from AiPromptTemplates.Contracts
for built-in text and supported variables. `GetAiPromptScenarioTemplatesQuery`
loads all configured scenarios in one uncached projection including inactive
rows. The separate runtime lookup selects active text for the requested locale,
then active English, then built-in text, then the key. The runtime cache is keyed
by scenario and locale and may retain prior values for up to five minutes.

Each catalog entry also exposes `responseFormatJson`, serialized from the same
`OpenAiRequestFactory` format used by provider requests. The admin displays this
read-only strict JSON schema alongside scenario-specific input and automatic
instruction guidance. Schema fields cannot be edited through prompt text.

Product label recognition accepts up to five owned photographs of one product in
one durable job. The `product-label` prompt reads visible packaging information;
missing values remain nullable and do not trigger the name-based nutrition
estimator. Quotas continue using the vision operation. Existing meal jobs retain
their vision-then-nutrition workflow. Additional image references protect uploads
from cleanup for the same seven-day retention period as the job.

Deploy migration `AddProductLabelRecognitionImages` before the API and worker,
then deploy the client. Existing jobs default to meal mode. Drain running label
jobs before rolling back application code; keep the additive schema to preserve
their results. No prompt data migration is needed: the new default is available
without overwriting saved vision, text or nutrition templates. An active admin
override takes precedence and may be cached for up to five minutes.
Preview remains the assembled input text, rather than the full provider payload.

Preview resolves an unsaved draft through the production `OpenAiRequestFactory`
without contacting the provider. Applying an active supported template rejects
unknown variables and text-parse instructions without `{{userText}}`. Legacy
keys remain accessible through the existing template API but are not advertised
as new runtime scenarios.

An explicit admin test runs the draft and selected locale through
`OpenAiFoodService`, preserving consent, profile access, operation deadlines,
reservation, reconciliation and cancellation. Test calls require the current
admin identity and an idempotency key and use the AI rate limiter and request
size bounds. Photo tests use an image uploaded by the caller and recheck asset
ownership before reading its content. Presigned uploads bypass the admin bearer
interceptor. Tests create no meal and do not publish the draft; uploaded assets
remain under the Images lifecycle. Automated verification uses substituted
providers and never makes live AI calls.

The workbench has explicit loading, validation, preview, result and failure
states. A successful preview gates the Apply action. Editing the prompt or sample
invalidates stale test results; switching scenario or language protects unsaved
changes. The existing revision history restores into the draft and requires a
new preview before publication. New catalog, preview and test routes are additive;
ship the backend before or together with the admin frontend. No migration or
configuration change is required.
