# Feature rollouts

Follow [module guidelines](../AGENTS.md) and the [flag lifecycle](../../docs/backend/FEATURE_ROLLOUTS.md).

- This module owns tester membership, registered definitions, audience evaluation,
  flag settings and both admin and current-user HTTP endpoints. Keep registration
  in the owning feature's composition code. Never seed demonstration entries.
- Use `Contracts` for definitions and the enabled-keys query. Keep read/write ports
  and projections in `Application.Abstractions`. Read the active user, membership
  and relevant modes through the composed reader in one statement.
- Keep tester edits independent of roles, authentication sessions and subscription
  state. Membership edits and the Users purge guard must acquire the same
  transaction-scoped account lock. Commit changes and audit entries together.
- Keep the existing route authorization and require feature access in addition to
  other permissions. Verify denied direct requests and revocation in the same
  session with [FeatureRolloutApiTests](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FeatureRolloutApiTests.cs).
- Run the module tests under `tests/`. Prepare Docker with
  `pwsh -NoProfile -File scripts/Ensure-Docker.ps1` before integration tests.
