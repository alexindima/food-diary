# Users application ports

Own aggregate/repository and role-catalog interfaces. They describe
tracked lookup/write/Google identity, administrative persistence reads and role
catalog operations. Public semantic capabilities and projection models belong
to Users Contracts. Preserve default interface forwarding and cancellation.

Depend only on Users Contracts, Domain and Domain.Contracts; never on central
Application.Abstractions, Identity or an implementation. Foreign use cases must
use semantic Users capabilities rather than acquiring aggregate repositories.

IUserBillingProfileReadModelRepository provides the persisted Billing profile through the existing projection adapter; it exposes no aggregate mutation.

All module projects and tests use `FoodDiary.Modules.Users.<Project>` identities and namespaces matching physical folders. Projects are siblings, including Application.Abstractions and PersistenceModel. Namespace changes preserve database schema, historical migration metadata, HTTP payloads and runtime behavior.

IUserCleanupService is an internal persistence port for one cleanup batch. UserCleanupBatch reports successful removals, skips and failures separately from LastExamined. A null cursor means no candidates. It is not a public module use case.
