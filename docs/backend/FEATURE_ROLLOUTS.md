# Authenticated feature rollouts

[FeatureRollouts](../../Modules/FeatureRollouts) owns tester membership, audience
rules, persistence, management endpoints and the current account’s enabled keys.
The web host calls `AddFeatureRolloutsModule` and `AddFeatureRolloutsPresentation`.
The admin UI uses the existing HTTP routes. Account cleanup registers
`AddFeatureRolloutsPersistence` so the purge transaction and tester edits take
the same lock before the membership is removed by cascade.

The registry is the set of `FeatureDefinition` registrations collected by
[FeatureCatalog](../../Modules/FeatureRollouts/Application/Services/FeatureCatalog.cs).
Register each definition once in its owning feature’s composition code.
Consumers reference `FoodDiary.Modules.FeatureRollouts.Contracts` for
`FeatureDefinition` and `GetEnabledFeaturesQuery` when needed.
Start with an empty registry. The database stores overrides and tester membership.
The admin page reads this registry live. Never copy its contents into an environment
file, a frontend catalog or a checklist.

| Mode | Authenticated audience | Temporary flag ready for removal |
| --- | --- | --- |
| Off | Nobody | No |
| Testers | Accounts with tester membership | No |
| Everyone | All active accounts | Yes |

A missing setting means Off. Unknown keys and invalid settings grant no access.
Administrators follow the same audience rules. A feature check is an additional
condition on top of sign-in, ownership, Premium and other existing permissions.
Membership never edits roles, tokens, active sessions or subscriptions.
Inactive accounts receive no access. Soft-deleted accounts cannot be edited
through the tester control. Restoring an account preserves its membership.
Permanent deletion removes membership by foreign key cascade.

## Add a flag

1. Choose a unique stable key matching `[a-z][a-z0-9-]{0,99}`. Never recycle a
   retired key. Define it once as a constant near the owning feature's contract.
   Register a singleton `FeatureDefinition` with the key and localized names
   and descriptions in English and Russian. Set `IsTemporary: false` only for
   a permanent switch. The example below uses symbols from the new feature.

   ```csharp
   services.AddSingleton(new FeatureDefinition(
       FeatureKey, NameEn, NameRu, DescriptionEn, DescriptionRu));
   ```

2. Put `[RequireFeature(FeatureKey)]` from `FoodDiary.Presentation.Api.Authorization`
   on each protected controller or action. Keep its ordinary authorization rules.
   Do not combine the gate with anonymous access or shared response caching.
   Cover alternate entry points, writes, downloads and background work separately.
   For a non-HTTP path, dispatch `GetEnabledFeaturesQuery` through `ISender` with the trusted
   authenticated account ID and check the key before executing the use case.
   Deny a missing key or failed lookup. A client-provided ID or tester claim
   cannot establish access.
3. In Angular declare the feature key once for that feature. Expose
   `readonly visible = inject(FeatureAccessService).enabled(featureKey)` and
   render its entry point inside `@if (visible())`. Use
   `canMatch: [featureGuard(featureKey)]` on the lazy route and retain normal
   guards. The generated SDK calls `GET /api/v1/features` for the current
   account. Only enabled keys come back. The service loads on demand and
   refreshes on navigation, return to a visible tab, session change or explicit
   `refresh()`. Call it after a gated operation is refused in a still-open view.
   UI access defaults to hidden while loading or unavailable. Server authorization
   rechecks on every request, including while a tab stays open.
4. Ship the schema and server before a client that uses the new contract. Leave
   the setting Off during mixed-version deployment. Apply normal SDK, OpenAPI
   and localization checks for any new operation.

## Operate and retire

In the admin user card, change **Tester** independently of the account editor.
In **New features**, choose and save the audience. An empty list is expected
before the first registration. Only administrators with a valid admin session
can use the management routes. The admin audit records actor, target, previous
and new values with actions `admin.tester.changed` and
`admin.feature.mode.changed` in the same transaction as the edit.
Repeating the current value creates no additional event.

Moving a temporary flag to Everyone shows **Ready for removal**. Reverting
to Testers or Off clears that indication and keeps the registration and
memberships. Existing requests may finish. Subsequent requests use the new
setting. In an incident select Off before removing any code.

For a successful rollout, verify Everyone in the target environment and check
remaining clients. Remove conditional UI, route and server gates in a reviewed
change while keeping ordinary authorization. Support older clients that still
need the key until they retire. Then remove the definition and obsolete tests,
and clean the exact setting by key in a reviewed migration when old binaries
are gone. Retain audit history. A retired row alone cannot enable a feature.
For an abandoned experiment remove the implementation with its guards.

## Quick lifecycle check for a developer or Codex

For a real release, open **New features** and use its current state and removal
badges. Search the selected key and its constant for surviving gates. Check
ordinary, tester and admin sessions against the actual guarded API and UI.
Keep a tester signed in when removing membership. Verify denial on the next
request and that refreshing hides the entry. Never toggle a live setting as a
test without authorization.

To verify the rollout cycle, run the [host scenario](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FeatureRolloutApiTests.cs)
and [admin smoke scenarios](../../FoodDiary.Web.Client/e2e/admin-smoke/admin-smoke.spec.ts) from the repository root.

```powershell
pwsh -NoProfile -File scripts/Ensure-Docker.ps1
dotnet test Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FoodDiary.Web.Api.IntegrationTests.csproj --filter FullyQualifiedName~FeatureRolloutApiTests
npm --prefix FoodDiary.Web.Client run test:e2e:admin:smoke -- --grep "feature rollout"
```

The host tests cover a test-only endpoint and the registered nutrition assistant.
They change tester membership and feature modes in an isolated database. The
browser uses local fixtures. Neither suite changes a deployed environment.
