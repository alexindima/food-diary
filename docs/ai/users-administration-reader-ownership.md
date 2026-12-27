# Administrative user reads

Users owns the account and its persisted state. The scoped
`IUserAdminReadModelRepository` provides detached administrative state,
manual Premium grant, account detail and dashboard summaries.
`UserRepository` owns tracked lookup and mutation. The independent access-token
security reader remains separate.

## Admin projections

Admin owns the user page filters, pagination and account card. Its handlers
consume `IAdminUserPageReader` and `IAdminUserDetailReader`. The adapters in
`FoodDiary.ReadModel.Composition/Admin` use the Users projection and exclude
the system content owner. The page preserves stable order and filtered totals.
The detail reader resolves the account, local date, latest eligible weight,
Premium access and diary activity inside a single snapshot with a five-query
budget. An unknown or hidden account stops the read before related data is loaded.

Authorization remains at the Admin boundary. Shared reads expose immutable
projections. Changes to the user still go through Users commands.

## Verification

`UsersAdministrationReaderOwnershipTests` checks port ownership.
`AdminUserPageIntegrationTests` checks filtering, paging, account visibility and
snapshot consistency on PostgreSQL. The Users infrastructure suite covers detached
projections and registration.
