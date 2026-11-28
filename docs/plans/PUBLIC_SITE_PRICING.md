# Public Premium pricing

The public `/pricing` and `/ru/pricing` pages compare free manual tracking with
Premium AI capabilities and show the approved monthly and yearly launch prices
in USD from [one display source](../../FoodDiary.Web.Client/src/app/features/public/pages/public-article/public-article-page.ts).
Both locales state when Paddle checkout will become available and send visitors
to free registration. The public pages only display prices.

The account uses the Paddle catalog preview when checkout is enabled. The
[Paddle production runbook](../backend/PADDLE_PRODUCTION_RUNBOOK.md) governs
checkout readiness and launch.

## TODO before enabling paid plans

- Connect and verify the chosen payment provider in the owning Billing module.
- Verify that the announced USD prices match the live Paddle catalog.
- Provide current public plan prices through a narrow read-only capability.
  Do not expose account, subscription, payment history or provider secrets.
  Use the generated API SDK for any new endpoint.
- Show localized monthly and yearly totals, billing periods and applicable tax
  information. Never maintain separate hardcoded prices in the marketing copy.
- Cover loading, unavailable configuration, provider failure, retry and final
  checkout price. If prices cannot be loaded, retain free signup and a clear
  unavailable state.
- Verify anonymous EN/RU pricing, authenticated checkout, subscription management
  and the provider's real sandbox flow before removing the launch notice.
- Update API contract snapshots and required tests if an endpoint is introduced.

Billing configuration controls checkout availability.
