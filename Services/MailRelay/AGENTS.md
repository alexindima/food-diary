# Mail Relay Guidelines

## Scope
Rules for `Services/MailRelay/`.

## Role
- Treat MailRelay as a separate service boundary with its own domain, database, host, client package, initializer, infrastructure, presentation, and tests.
- Prefer the layer-specific `AGENTS.md` file in each child project for concrete rules.
- Keep MailRelay changes inside this folder unless integration with the primary FoodDiary app explicitly requires a client-package call from `FoodDiary.Integrations`.

## Project Guides
- Application layer: `FoodDiary.MailRelay.Application/AGENTS.md`
- Client package: `FoodDiary.MailRelay.Client/AGENTS.md`
- Domain layer: `FoodDiary.MailRelay.Domain/AGENTS.md`
- Infrastructure layer: `FoodDiary.MailRelay.Infrastructure/AGENTS.md`
- Initializer: `FoodDiary.MailRelay.Initializer/AGENTS.md`
- Presentation layer: `FoodDiary.MailRelay.Presentation/AGENTS.md`
- Web API host: `FoodDiary.MailRelay.WebApi/AGENTS.md`
- Tests: `tests/AGENTS.md`

## Cross-Service Rules
- Keep executable hosts as composition roots.
- Keep PostgreSQL queue state as the source of truth even when RabbitMQ is active.
- Treat absent, empty and whitespace-only enqueue keys as independent messages. Preserve every other key exactly. After a concurrent key conflict, read the winner in a separate statement in the same transaction. Only the insert winner may add an outbox message. Test both the blocked insert and an ordinary retry.
- Persist a provider event and its suppression through one atomic writer. Replays of a provider key must return the original event without changing a later operator decision. Reconcile legacy partial writes against operator history before reapplying a suppression.
- Reclaim expired publication attempts within the configured budget. Check the outbox ID, attempt and live lease before publication and on both outcomes. Republish the same email ID so a duplicate broker delivery cannot claim an already sent email.
- Keep HTTP payload mapping in presentation, use cases in application, delivery/storage/provider implementations in infrastructure, and relay business rules in domain.
- Do not let primary FoodDiary core projects reference MailRelay internals directly; use `FoodDiary.MailRelay.Client` through approved integration boundaries.

## Commands
- Build service projects: `dotnet build FoodDiary.slnx`
- Service integration tests: `dotnet test Services/MailRelay/tests/FoodDiary.MailRelay.IntegrationTests/FoodDiary.MailRelay.IntegrationTests.csproj`
- Architecture guardrails: `dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj`
