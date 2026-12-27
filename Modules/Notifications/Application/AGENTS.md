# Notifications Application Module Guidelines

## Scope

Rules for `Modules/Notifications/Application/`.

## Role

- Own notification feed, preferences, web-push subscription and delivery orchestration use cases.
- Depend on other business areas through their narrow owner contracts.
- Keep persistence, provider implementations, HTTP transport and host configuration outside this project.

## Boundaries

- Do not reference the core `FoodDiary.Application` project.
- Register module handlers, validators and application services through `AddNotificationsModule`.
- Keep notification aggregate mutation inside this module; consumers use semantic notification contracts.

MarkNotificationRead intentionally preserves its existing Dietologist.InvitationNotFound
error for missing/foreign notifications. NotificationErrors owns the literal legacy
code and message, without a reverse Dietologist contract dependency. Preserve this
wire compatibility until an explicit API change is approved. See docs/ai/feature-error-retirement.md.

Application consumes scalar Users types through Users.Domain.Contracts and semantic
capabilities through Users.Contracts. Do not reference the aggregate-bearing
Users.Domain assembly for these types.

GetWebPushSubscriptionsQueryHandler reads active subscription projections directly.
ProfileNotificationReadService implements only the Users-owned profile read port;
do not restore a same-module forwarding subscription service or unused read methods.

Use NotificationUserContext.ExcludedType for the feed, HTTP unread count and
post-commit client refresh. Apply visibility before ordering and limiting rows.
Skip a refresh when the current profile cannot be loaded.
