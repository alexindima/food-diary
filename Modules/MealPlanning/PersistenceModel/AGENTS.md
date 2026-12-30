# MealPlanning persistence model

Own all seven MealPlans/ShoppingLists EF configurations and explicit model-builder
registration. No dependency on shared DbContext. Use canonical configuration namespaces; preserve tables, indexes, xmin, converters, field access, delete behavior and
the scalar ShoppingList.UserId relationship via `HasOne<User>().WithMany()`.
Ignore transient MealPlanMeal.RecipeSnapshot and MealPlanProduct.ProductSnapshot.
Keep the scalar Recipe and Product FKs.
Source provenance IDs are scalar indexed values, not foreign keys. No new migration
is expected from physical extraction.

Central typed composers preserve six Favorites Cascade FKs and five MealPlanning relationships. MealPlan and ShoppingList use User Cascade, with an optional user for MealPlan. MealPlanMeal uses Recipe Restrict, MealPlanProduct uses Product Restrict and the optional ShoppingListItem product uses SetNull. Same-owner mappings, indexes, converters and source provenance stay local. Central Infrastructure references Products.Domain explicitly.
