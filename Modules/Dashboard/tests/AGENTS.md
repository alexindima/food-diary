# Dashboard tests

Application tests own snapshot composition and validation. Substitute IDashboardBodyReadService and IDashboardMealsReadService directly. Keep SQL projections, pagination, trend bucketing and hydration limits covered in Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/Dashboard.
Own Dashboard DI registration and UTC date-normalization tests here. Mixed composition, HTTP and shared PostgreSQL fixture tests stay with their established owners.
Use normal dotnet test, without collectors. Do not add wall-clock performance gates.
