# Billing Infrastructure Guidelines

- Own Billing repositories, checkout lock, transaction runner and complete `AddBillingModule` registration.
- Own Billing provider adapters/options alongside repositories; depend on shared HTTP primitives where needed. Keep central database lifecycle/migrations in `FoodDiary.Infrastructure`.
- Translate unique-constraint races for provider event and external payment identifiers into existing idempotent semantics.

BillingDbContext owns subscriptions, payments and webhook records. Register it through the shared context factory. Repositories receive only owner sets and synchronize the current shared transaction before reads, including after intermediate saves and on scope reuse. The transaction runner retains owner advisory-lock SQL and delegates unconditional save, commit/retry and reset to IModuleTransactionCoordinator. Its exception translator runs after transaction disposal and before tracker cleanup, so Added entries remain available for exact duplicate classification. Duplicate payment/webhook translation inspects DbUpdateException.Entries so it works for owned tracking. Preserve exact PostgreSQL constraint names. Checkout session locks, provider adapters, User FKs and migrations remain unchanged.

Repository registrations use the live coordinator CurrentTransaction; neither registration nor the runner consumes FoodDiaryDbContext. PostgresBillingCheckoutLock derives the unchanged user key and acquires IModuleSessionLock. Central infrastructure owns the separate connection and lease; Billing has no central Infrastructure reference. Lease disposal belongs to the checkout caller and neither commits nor retries provider calls.

YooKassa recurring payments use a persisted key of at most 64 characters and carry renewal=true and renewal_period_start metadata. Verified webhooks and direct responses use the same anchor. A payment captured after the collection window starts a fresh period on capture. Preserve the provider occurrence timestamp independently. Legacy renewals without an anchor are resolved from stored payment/subscription state in Application. For an identified renewal expose the financial outcome and renewal marker to Application. Payment cancellation alone does not cancel the subscription.

Stripe webhook endpoints must subscribe to invoice.paid (invoice.payment_succeeded is also accepted). Map signed paid subscription invoices to financial-only events keyed by invoice ID, with amount_paid converted from Stripe minor units and the purchased period from invoice lines. Subscription notifications remain responsible for access/state; old or duplicate invoice deliveries must not alter that state. Keep invoice metadata out of stored provider JSON.

Preserve Added state when an already tracked new subscription is updated again before its first save (for example, when the webhook grants Premium). Changing it to Modified suppresses its insert and breaks the payment foreign key.
