# Users consumer contracts

Own semantic Users capabilities, profile/admin/authentication projection models,
account-status filtering and UserErrors. Preserve wire contracts, signatures,
nullability, error values and cancellation/default parameters.

Users/Common/UserAuthenticationErrors owns account-state and identity-link failures.
Preserve Authentication-prefixed wire codes, which differ from existing UserErrors.
Shared AuthenticationErrors supplies generic credential/token failures. Never depend
on Identity or Admin to obtain error factories.

Do not expose User/Role aggregates or repository interfaces here. The existing
UserCalorieSchedule, UserPreferenceUpdate and UserId belong to Users
Domain.Contracts. Do not reference the aggregate-bearing Users Domain assembly.

Do not reference the retired central Application.Abstractions, Identity contracts, application
implementations, Infrastructure, HTTP or provider SDKs. Identity contracts may
depend on these Users capabilities, never the reverse. CurrentUserAccessResolver,
ICurrentUserAccessService and UserIdParser belong to the sibling Users.Access.Contracts project.
Callers that only check access should reference that project directly.

IUserSessionRevocationService and IUserProfileImageService are consumer-owned semantic capabilities implemented by Identity and Images. Expose revocation, URL resolution and cleanup requests without foreign aggregates or repositories.

IUserFastingReminderReadService and IUserCommentAuthorReadService expose batch
read-only dictionaries keyed by UserId, containing only reminder hours or author
names. Missing users are omitted. Author reads preserve all account states; reminder reads omit inactive, deleted
and non-consenting accounts. Neither grants authentication/access. No IQueryable or aggregate escapes these contracts.

Administration reads/mutations and billing access/profile/trial/Premium operations use public requests. Their handlers remain in Users Application. Mutations participate in the caller unit of work. Billing dispatches CheckUserAccessQuery; the existing narrow ICurrentUserAccessService capability remains valid for other callers.

Public request slices live under Commands and Queries; other contracts live under Common and Models. Use FoodDiary.Modules.Users.Contracts namespaces matching their folders. Do not repeat a Users folder inside this project.

All module projects and tests use `FoodDiary.Modules.Users.<Project>` identities and namespaces matching physical folders. Projects are siblings, including Application.Abstractions and PersistenceModel. Namespace changes preserve database schema, historical migration metadata, HTTP payloads and runtime behavior.

Callers dispatch CleanupDeletedUsersCommand through ISender. Do not expose IUserCleanupService here. The cleanup request is an independently committed IRequest<UserCleanupResult> without the automatic transactional command marker. Preserve distinct counts for deleted, skipped and failed accounts so JobManager can retry a complete outage.

IUserContentRetentionParticipant is an owner-side lifecycle extension used only by
scheduled account purge. It detects retained references and transfers selected
owned content inside Users' coordinated transaction; it must not save, commit or
mutate foreign aggregates. Configured successors and automatic system ownership both retain only referenced
composition, after owner-side removal of identifying text and images.

All retention participants first lock their source-owned rows in participant/ID
order before any authoritative reference read or transfer. Their locks share the
caller's per-user transaction. A negative external preflight does not authorize
deletion after new references appear: scheduled cleanup defers the item until a
later full pass, and strict fixture cleanup refuses transfer and deletion.
