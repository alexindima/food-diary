# Hydration consumer API

Own immutable read models and owner queries for entries, daily totals and half-open UTC interval totals. Consumers dispatch through ISender; Contracts must not export service interfaces or repositories. Preserve user scoping, dates, ordering and cancellation.

`ReadHydrationByDayQuery` takes the same local calendar boundaries as the Meals read for diary statistics. Sum milliliters as `long` in one owner-filtered query. Return populated dates only.
