# Telegram Stars Premium

FoodDiary offers an automatically renewing **500 XTR / 30 days** Premium
subscription. The price is configurable; 30 days means 2,592,000 seconds, not a
calendar month. Stars purchase prices vary by platform and country: 500 Stars
must not be advertised as a guaranteed USD 6.50 checkout price.

Premium belongs to the FoodDiary account that created the invoice. The website
keeps Paddle monthly/yearly checkout and offers Stars to linked Telegram
accounts. The Telegram Mini App offers only Stars. An existing paid subscription
must be canceled and allowed to expire before starting a different provider;
there is no automatic provider migration or prorating.

## Configuration

New checkouts are disabled by default. API settings:

| Setting | Default / purpose |
| --- | --- |
| `TelegramStars:CheckoutEnabled` | `false`; enable only after the acceptance checks below |
| `TelegramStars:PremiumPrice` | `500`; integer from 1 through 10,000 |
| `TelegramStars:UseTestEnvironment` | `false`; Bot API test endpoint and accelerated 300-second subscription when true |
| `TelegramAuth:BotToken` | Existing bot token; reused for invoice creation and cancellation |
| `TelegramBot:ApiSecret` | Existing shared bot-to-API secret, at least 16 characters |

The bot uses `TelegramBot:Token`, `TelegramBot:ApiSecret`,
`TelegramBot:ApiBaseUrl`, `TelegramBot:WebAppUrl` and
`TelegramBot:UseTestEnvironment`. The API and bot must target the same bot and
Telegram environment. In environment variables, replace `:` with `__`.
Keep tokens and secrets in the existing secret store; never put them in source,
commands, screenshots or logs. No Paddle provider token is used for Stars.

Keep exactly one polling bot instance per token. Do not install a competing
webhook or test poller against the production token. The durable receiver requests
`message`, `callback_query`, `pre_checkout_query`, and `subscription` updates even
when diary operations are disabled. It advances the polling offset only after
the API commits either the financial result or a quarantined observation.
For a payment, refund or subscription update the bot recognizes exactly one
non-success acknowledgement, HTTP 400 with `Billing.TelegramUpdateQuarantined`.
All other HTTP failures, invalid responses and storage exceptions leave the
update unacknowledged. Pre-checkout still requires immediate approval or rejection.

### Reconcile a quarantined update

An authenticated, bounded financial envelope can be valid on the wire and still
fail a business check, for example when Telegram sends a new subscription state.
Billing saves the normalized envelope in `BillingWebhookEvents.ParsedEventJson`
under the original `TelegramStars` and `stars-update:<updateId>` key. The row is
failed with its retry budget exhausted. The billing exhausted-queue alert covers
it, and the generic webhook worker cannot claim it. No raw Telegram message is
stored. Keep one bot identity per billing store and Telegram environment.

1. Review the failed Stars receipt and its reason in the restricted billing
   environment. Verify the invoice, payer, charge and provider state independently.
   Keep identifiers and the stored envelope out of logs, tickets and chat.
2. Correct the cause first. An authorized operator can resubmit the original
   bounded envelope through the authenticated bot endpoint
   `POST /api/v1/billing/telegram-stars/updates` from the same environment.
   Preserve every field, timestamp and the original update ID. Never reset the
   attempt counter or feed the envelope to the generic webhook parser.
3. Verify the same receipt is processed, the saved envelope is erased and
   payment history and access agree. Another quarantine acknowledgement leaves
   it pending review. A different envelope with the same ID is a conflict.
   Escalate irreconcilable observations for manual review without editing the
   original receipt or granting access from an unverified observation.

## Payment and access

The API creates an opaque, server-owned invoice contract containing the account,
Telegram payer, amount, currency and quoted period. The period is saved with the
checkout and used for purchase, renewal and refund history; changing runtime
settings does not reinterpret an existing order. Legacy orders without period
metadata retain 30 days. Pre-checkout requires the matching linked
account, XTR, the saved amount, a fresh invoice (15 minutes), and one reserved
checkout. A forwarded link cannot grant access to another account. Re-delivery
of the same pre-checkout is safe; a new attempt needs a new invoice.

Closing the native payment dialog before approval does not cancel the server's
invoice. Retrying checkout reopens the same fresh, unreserved Stars invoice,
including after an app reload. The bounded provider URL is kept with the protected
checkout quote and is never logged. Resume does not call Telegram, create a row,
change the quoted price/period or restart its 15-minute lifetime. Approved or
paid invoices cannot be reopened through this path. Legacy orders without a saved
URL keep the original cooldown. Expired orders that were never approved use
normal checkout creation. An approved pending invoice reserves the account
across retries and provider changes until the outcome is reconciled. The
15-minute window limits approval of a new charge, not delivery of an existing
charge. A retry receives the existing checkout-in-progress response.

### Uncertain pre-checkout outcomes

1. Confirm the environment, account, invoice and original approval update.
   Check the bot receiver, intake offset, quarantined updates, payment ledger,
   pending refunds and the protected transaction history for that exact payer.
   A timed-out bot response or an expired query can also be a duplicate answer.
   Neither proves that the charge failed.
2. If payment succeeded, recover the original provider update through the
   existing intake path. Verify the receipt, one charge, the original invoice,
   the paid expiration and the user role from a fresh scope. A previously
   processed payment for a displaced invoice needs a separate reconciliation
   against all later charges, refunds and agreements. Replaying a processed
   receipt alone cannot restore a historical entitlement.
3. If the provider confirms that no payment was or can be collected, record
   that evidence and the observed subscription version in the support case.
   Only an authorized operator may close this reservation as canceled under
   the billing user transaction lock. Recheck the exact owner, provider,
   pending status, invoice and approval event, version, absence of charges,
   refunds and queued observations. Stop if any check changed. Preserve the
   invoice and receipts. Verify a fresh checkout is allowed and no Premium
   or recurring cancellation was issued. Never clear a refund intent.
4. If the outcome remains uncertain, keep the reservation and escalate for
   provider reconciliation. Do not replace it based on elapsed time.

Only a confirmed recurring payment grants access. Neither an invoice link,
pre-checkout approval, nor the Mini App's `paid` callback grants Premium. The
Mini App waits for the API entitlement. A renewal uses Telegram's paid expiration
and advances the common account expiration. Duplicate updates/charges and old
payments do not extend access twice or shorten a newer paid period.

`Users.PremiumAccessEndsAtUtc` bounds paid Stars privileges at sign-in, session
refresh, and AI authorization. The exact UTC expiration removes Premium even if
the bot misses a renewal-state notification. A null value preserves existing
permanent grants and existing Paddle behavior.

Cancellation uses the first recurring charge ID with
`editUserStarSubscription`. It stops future renewal and preserves the paid
period. The bot also accepts Telegram's subscription state updates. Cancellation
and confirmed-payment intake continue when new checkout is disabled.

The bot confirms disabled auto-renewal in a separate chat message with the paid
Premium expiry, rendered in the account language (Russian or English) and profile
time zone. An invalid or missing zone falls back to UTC; the displayed offset is
explicit. The dedicated `billing-cancellation-telegram` job checks pending
cancellations every minute, independently of email. A transient Telegram failure
retains the intent for retry without changing cancellation or access. Completed
notices and permanently unavailable recipients are marked handled separately
from email. Telegram provides no sendMessage idempotency key, so a crash or an
ambiguous response after actual delivery can still cause a repeated message.

Before sending, the job checks the current active account, linked original payer,
current Stars subscription, disabled renewal and matching unexpired paid period.
Expired, resumed or superseded cancellations are skipped. This also applies to
existing cancellation history when the nullable delivery marker is introduced;
only still-current eligible cancellations can receive a confirmation on rollout.

## Refunds and support

`/premium` opens subscription settings; `/terms` opens the page containing the
subscription terms; `/paysupport` gives `admin@fooddiary.club`. The same terms and
support address appear on the website. Support requests need the receipt and
payment date, never a password or login code.

There is no new public refund endpoint or automatic refund button. An authorized
operator can issue a Stars refund with Telegram's `refundStarPayment`, using the
saved original Telegram charge ID. The bot's `refunded_payment` update records
the refund. A refund of the current paid period revokes its access immediately
and cancels renewal; an older-period refund preserves a newer paid period.

Revocation and a pending cancellation intent commit before the bot acknowledges
the refund. The minute-based billing inbox job processes ordinary webhook rows
first, then selects up to three pending Stars cancellations with a known first
charge, including intents saved before this change. A provider failure contributes
to the job's failed count and leaves the marker available on subsequent runs.
Recovery rechecks the marker under the checkout lease. Telegram HTTP runs outside
the database transaction and the ordered polling loop. A duplicate refund does
not duplicate the financial record. Do not clear the intent manually to unblock
checkout. Refund-before-payment delivery cannot restore refunded access when the
delayed payment arrives.
Financial recovery uses the saved subscription rather than browser account
authorization, so cancellation also completes for an inactive or deleted account.

An out-of-order refund is an unmatched financial observation until the matching
payment arrives. Only a confirmed first recurring transaction for the same user,
customer, invoice and subscription identifies the cancellation agreement. A later
paid period supersedes an unsent cancellation for an older period. A cancellation
already confirmed by Telegram still disables renewal for that same agreement.

While a refund is unmatched, the original checkout must remain available for
reconciliation. This blocks reopening or replacing it even after the 15-minute
approval window expires. The checkout handler rechecks under the billing lock
after provider calls. Before rollout, reconcile historical subscriptions whose
first charge is missing or points to a renewal against confirmed transactions.
Never authorize cancellation using a renewal identifier.

Physical account cleanup takes the billing transaction lock before the user row.
It skips an account with an unmatched refund or pending cancellation and retries on
the next pass. Monitor skipped accounts. Reconcile missing payment evidence through
the existing billing process. Never fabricate a charge or clear the marker manually.

Newly completed Stars receipts retain a versioned SHA-256 fingerprint in
`ExternalObjectId` instead of the raw update. Exact repeats remain recognizable
after the checkout and payments have been purged. Reuse of an update ID with
different fields fails validation. Older receipts without a fingerprint still
need the invoice to validate a repeat. Reconcile such historical failures before
advancing the cursor. Deploy the matching API, workers and bot together and
drain older writers before enabling receipt creation with the new format.

## Rollout and acceptance

1. Apply `20261105145019_AddPremiumAccessExpiration` and deploy the API with
   checkout disabled. The nullable column is additive and leaves existing grants
   unchanged. Deploy the matching bot and frontend before enabling checkout.
2. Use Telegram's dedicated test environment and a separate test bot/account.
   Set both test-environment flags consistently. Keep production checkout off.
   Test subscriptions use **300 seconds (5 minutes)** so renewal and expiry can be
   observed quickly. Telegram rejects the production 2,592,000-second period on
   its test server; test invoice titles/descriptions explicitly show 5 minutes.
   The selected test price is charged again on each successful five-minute renewal.
3. Link the test account; check website Paddle plus Stars and Mini App Stars
   only. Complete a 500 XTR invoice and verify that both clients see the same
   Premium account and the provider expiration.
4. Verify a provider renewal, cancellation from both FoodDiary and Telegram,
   insufficient Stars/failed renewal, refund, duplicate delivery, and an API
   outage during delivery. Confirm no duplicate charge records or access grants.
5. Verify the support command/terms and expiry at the exact UTC boundary. Enable
   production checkout only after recording this provider acceptance separately.

Automated tests cover gateway requests, authenticated transport, replay/order
rules, refund recovery, expiration and real PostgreSQL transaction concurrency.
Rendered Chrome checks use controlled API/native-invoice fixtures. They do not
prove a real Telegram purchase, renewal, payout or production configuration.

Watch API failures on `/billing/telegram-stars/updates`, bot intake retries,
pre-checkout rejections/timeouts, cancellation failures and pending refund
intents. Correlate by bounded update/receipt identifiers in protected billing
history; never log raw updates, bot tokens, credentials or invoice URLs. Existing
rate limits apply. Financial records contain the minimized payment envelope,
not diary content; existing billing retention/access rules apply.

Telegram retains undelivered updates for at most 24 hours. Recovery beyond that
window needs operator reconciliation with `getStarTransactions` and protected
billing records; this change does not add a reconciliation job or assume delivery
is permanent. A recovered history discrepancy must be resolved before claiming
renewal acceptance. Short outages retry automatically. If the first payment is
missing, do not infer access from the client callback.

To stop sales, set `TelegramStars:CheckoutEnabled=false` while keeping API, bot,
token, secret and payment intake running for existing subscriptions/refunds.
Rolling the bot back to a version that ignores payment updates is unsafe after
sales start. Prefer a forward fix; preserve the nullable column and receipts on
rollback. Disabling sales does not itself cancel existing renewals.

## Official contracts

- [Digital goods and Stars payments](https://core.telegram.org/bots/payments-stars)
- [Recurring invoice links](https://core.telegram.org/bots/api#createinvoicelink)
- [Telegram maintainer confirmation of test periods](https://github.com/tdlib/td/issues/3309)
- [Successful payment fields](https://core.telegram.org/bots/api#successfulpayment)
- [Subscription changes](https://core.telegram.org/bots/api#subscription)
- [Cancel a Stars subscription](https://core.telegram.org/bots/api#edituserstarsubscription)
- [Refund a Stars payment](https://core.telegram.org/bots/api#refundstarpayment)
- [Transaction reconciliation](https://core.telegram.org/bots/api#getstartransactions)
- [Update retention](https://core.telegram.org/bots/api#getting-updates)
