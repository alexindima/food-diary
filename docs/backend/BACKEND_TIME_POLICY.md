# Backend Time Policy

Date: 2026-03-28

## Goal

Keep backend time-dependent behavior deterministic, testable, and consistent across layers.

## Rules By Layer

### Application

- Use .NET `TimeProvider` for current UTC time.
- Do not call `DateTime.UtcNow` directly in handlers, services, or validators.

### Presentation

- Do not call `DateTime.UtcNow` directly in controllers or HTTP mappings.
- Inject `TimeProvider` when presentation code needs current UTC time.
- Keep controllers and HTTP mappings deterministic in tests by using a fixed `TimeProvider`.

### Infrastructure

- Use `TimeProvider` for operational timestamps, expirations, quota windows, and repository-side defaults.
- Direct `DateTime.UtcNow` is allowed only in generated EF migration snapshots or other generated artifacts.

### Domain

- Domain time policy is intentionally stricter and needs explicit design decisions.
- Until the domain refactor pass, avoid broad churn.
- New domain code should prefer receiving normalized timestamps from callers when practical.
- Existing direct clock usage in domain is tracked separately and should be reduced deliberately, not opportunistically.

## Approved Exceptions

- Generated files may contain fixed or generated UTC timestamps.
- Tests may use `DateTime.UtcNow` when they are explicitly testing relative current-time behavior, but fixed `TimeProvider` implementations are preferred for deterministic behavior.

## Immediate Migration Order

1. Presentation mappings and controllers
2. Infrastructure services and repositories
3. Application leftovers
4. Domain audit fields and events in a dedicated pass

## Body measurement calendar dates

Weight and waist measurements belong to the date selected in the client, not the UTC date of the submission instant. Existing storage and response values encode that calendar date as UTC midnight; no historical records are rewritten. Clients must preserve the date when editing and display it without a local-time conversion. The web date picker uses the device calendar to choose today's date.

Use the user's current calendar day as the inclusive cutoff when selecting current weight or waist and initializing either body goal. Include the staged measurement when it is eligible, excluding its previous version when it moves. Use the latest eligible measurement even when an older measurement triggered the check. Keep future records in history without promoting them to current values. Required dates on tracking requests must be present in JSON and later than the minimum calendar day. Use `JsonRequired` on the property and `RecordedDate` on the record parameter.

The users-pending-body-goals job checks consenting owners every 15 minutes. Each owner is rechecked in a separate atomic command under the same body-goal lock used by measurement and target writes. A missed run is recovered from stored measurements, with no lower date cutoff. Goal history starts at activation time. Reads never write goals. See MeasurementBoundaryTests for rollover, catch-up, backfill and moved-row scenarios.

`GET /statistics/summary` accepts optional paired `bodyDateFrom` and `bodyDateTo` (`YYYY-MM-DD`) for inclusive measurement bounds. They are validated for completeness, ordering, and the existing maximum period. Nutrition continues to use the `dateFrom`/`dateTo` instants. Requests without the new pair retain the legacy UTC-date interpretation for compatibility; old clients should upgrade to use explicit calendar bounds. This does not change profile time-zone settings or meal timestamp semantics.

Run `npm run test:ci:measurement-timezones` in `FoodDiary.Web.Client` for the frontend matrix (UTC, Tbilisi, Los Angeles, St. John's, Kathmandu, Kiritimati, Pago Pago, Berlin, Lord Howe). Statistics application tests cover the same zones, DST transitions, and invalid ranges. `MeasurementCalendarDateIntegrationTests` verifies persisted adjacent-day weight/waist entries through HTTP and PostgreSQL.

## Dashboard local calendar

The web dashboard sends the selected calendar date (encoded at UTC midnight) and the device IANA `timeZoneId`. The backend resolves each local midnight independently, including the next midnight and all seven nutrition buckets. Never add a fixed 24 hours to derive the next local day. Ambiguous midnight uses its earliest occurrence; an invalid midnight advances to the first valid local time. A nonexistent selected calendar day is rejected. Invalid zone IDs return validation errors rather than silently using UTC.

`timeZoneOffsetMinutes` remains a legacy fixed-offset fallback when `timeZoneId` is absent; no zone and no offset retain UTC behavior. The named zone takes precedence. No persistent time-zone or measurement migration is required. Existing profile time-zone settings are not overwritten.

`DashboardCalendarRange` carries calendar bounds separately from UTC event bounds. Weight/waist latest and trend reads, exercise totals, daily advice and cycle and TDEE calculations use calendar dates. TDEE daily calorie keys use the same local calendar as its weight/exercise samples. Meals and hydration use the actual event interval. Nutrition bucketing preserves local days and calendar-day divisors across DST with one weekly read. Hydration fallback reads opt into exact bounds instead of expanding to UTC dates. Today's quick water entry uses the current instant; historical quick entries use local noon.

Standalone TDEE resolves the current date and meal boundaries from the saved profile zone, falling back to UTC when unavailable. Dashboard TDEE uses the dashboard calendar, including its legacy UTC default when a selected date carries no zone. At the minimum of three weights, adaptive TDEE uses the same forward and backward smoothing as longer series.

Regression checks: `DashboardCalendarTests`, `LocalCalendarTests`, `DashboardTimeZoneIntegrationTests` (HTTP and PostgreSQL), and the frontend `test:ci:measurement-timezones` matrix now covering dashboard helpers as well as measurement histories. The user-scoped output cache varies by all query parameters, including `timeZoneId`.

## Nutrition and hydration goal history

Users owns `UserGoalRevision` and `UserGoalHistory`. A changed calorie, nutrient, water,
hydration, step or calorie-cycling setting takes effect for the entire current calendar
day in the saved user time zone (`UTC` when unset). `RecordedAtUtc` records the instant;
`EffectiveFrom` is a calendar date and is never shifted when reporting in another zone.
Multiple changes on one day resolve by the monotonically increasing profile revision.
Changing the profile time zone does not rewrite existing effective dates.

Current values remain on `UserNutritionProfile`. Its concurrency version and goal
revision counter coordinate the profile and append-only history in one transaction.
Snapshot identities are independent of the counter so competing saves reach the
existing profile concurrency check; a failed save rolls back its history too. Tracked
profile reads do not load historical revisions. Dated projections read one baseline
plus the last revision of each day in a bounded range, without tracking entities.

Dashboards resolve daily goals by calendar date. The seven-day calorie target sums
the seven days ending on the selected day; a multi-day report sums its own period.
Nutrient targets use the period's daily average, matching consumption averages, and
water targets sum the daily values. A period containing an unset nutrient/water goal
keeps that target null. Dated hydration totals and diary calorie summaries also use
the historical values. Gamification compares each recent day's calories to that day's
target; weekly check-in suggestions use the selected week's average target, including
calorie cycling. Weight and waist goals keep their existing separate histories.

`AddUserGoalHistory` seeds existing profiles with their actual current values, including
nulls, as a baseline from `DateOnly.MinValue` (PostgreSQL `-infinity`). Previously
overwritten values cannot be recovered. New accounts retain existing registration
defaults. Apply the migration with stopped writers and the matching application;
old writers cannot record history. Down removes history and its counter but leaves
the latest profile values intact. Prefer roll-forward once history has been collected.

## Gamification and prelogged meals

The overview uses the resolved calendar for both calorie buckets and streak
days. Omitting the zone is equivalent to UTC. Both inclusive reads stop one tick
before the next calendar day begins. Permanent awards always use the saved
account zone (UTC for a missing or obsolete zone).

When a scheduled evaluation runs late, evaluate eligible streak milestones in calendar order. Each award uses the date on which its threshold was reached, including separate dates for milestones crossed during the delay.

The evaluation worker processes today's streak and stores the earliest future
meal day's local start in UTC as the next evaluation of the same outbox row.
A new meal, a change to its instant or an account zone change requests immediate
evaluation. The worker reads the current meal dates again at dispatch, so deleted
meals cannot extend a streak. Revision and lease checks protect finalization.
A local day can be shorter or longer than 24 hours.

### Recheck an account after upgrading the evaluation worker

A worker running the old code could complete a request before a prelogged
meal day began. The next normal evaluation repairs this. For a known affected
account that has had no subsequent activity, an operator can request a one-off
evaluation after all workers have been upgraded. Preview one account by binding
`$1` to the approved user UUID in a parameterized PostgreSQL session.

```sql
SELECT e."Revision", e."ProcessedOnUtc", max(m."Date") AS last_meal_instant
FROM "AchievementEvaluationOutbox" e
JOIN "Meals" m ON m."UserId" = e."UserId" AND m."Date" > e."ProcessedOnUtc"
WHERE e."UserId" = $1 AND e."ProcessedOnUtc" IS NOT NULL
GROUP BY e."Revision", e."ProcessedOnUtc"
```

A later instant can still belong to the same calendar day. Confirm that the
meal belongs to a later local date before proceeding. For an authorized repair,
bind the same UUID and the observed revision as `$2` (bigint). Execute in a
transaction and commit only a single matching result.

```sql
UPDATE "AchievementEvaluationOutbox" AS e
SET "Revision" = e."Revision" + 1, "ProcessedOnUtc" = NULL,
    "CreatedOnUtc" = statement_timestamp(), "NextAttemptOnUtc" = statement_timestamp(),
    "AttemptCount" = 0, "LastError" = NULL
WHERE e."UserId" = $1 AND e."Revision" = $2
  AND e."ProcessedOnUtc" IS NOT NULL AND e."DeadLetteredOnUtc" IS NULL
  AND e."LockedBy" IS NULL AND e."LockedUntilUtc" IS NULL
  AND EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = e."UserId"
              AND u."IsActive" AND u."DeletedAt" IS NULL)
  AND EXISTS (SELECT 1 FROM "Meals" m WHERE m."UserId" = e."UserId"
              AND m."Date" > e."ProcessedOnUtc")
RETURNING e."Revision"
```

Zero rows means the state or eligibility changed. Recheck before any further
action. After the worker runs, verify the account's awards and either a completed
row or a pending request for the next local meal day. The repair never inserts
awards directly.
