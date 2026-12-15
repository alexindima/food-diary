using FoodDiary.Modules.Usda.Contracts.Queries.SearchUsdaFoods;
using FoodDiary.Presentation.Api.Requests;
using FoodDiary.Results;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Fasting.Application.Commands.EndFasting;
using FoodDiary.Modules.Fasting.Application.Commands.ExtendActiveFasting;
using FoodDiary.Modules.Fasting.Application.Commands.PostponeCyclicDay;
using FoodDiary.Modules.Fasting.Application.Commands.ReduceActiveFastingTarget;
using FoodDiary.Modules.Fasting.Application.Commands.SkipCyclicDay;
using FoodDiary.Modules.Fasting.Application.Commands.StartFasting;
using FoodDiary.Modules.Fasting.Application.Commands.UpdateCurrentFastingCheckIn;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingInsights;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingStats;
using FoodDiary.Modules.Hydration.Application.Commands.CreateHydrationEntry;
using FoodDiary.Modules.Hydration.Application.Commands.DeleteHydrationEntry;
using FoodDiary.Modules.Hydration.Application.Commands.UpdateHydrationEntry;
using FoodDiary.Modules.Hydration.Contracts.Models;
using FoodDiary.Modules.Hydration.Application.Queries.GetHydrationDailyTotal;
using FoodDiary.Modules.Hydration.Application.Queries.GetHydrationEntries;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.CreateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.DeleteShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.UpdateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetCurrentShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingListById;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingLists;
using FoodDiary.Modules.Usda.Application.Commands.LinkProductToUsdaFood;
using FoodDiary.Modules.Usda.Application.Commands.UnlinkProductFromUsdaFood;
using FoodDiary.Modules.Usda.Application.Queries.GetDailyMicronutrients;
using FoodDiary.Modules.Usda.Application.Queries.GetMicronutrients;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.DeleteWaistEntry;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.CreateWaistEntry;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.UpdateWaistEntry;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Queries.GetLatestWaistEntry;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Queries.GetWaistEntries;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Queries.GetWaistSummaries;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Queries.GetWaistHistoryPageSummary;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.DeleteWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.CreateWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.UpdateWeightEntry;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetLatestWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetWeightEntries;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetWeightSummaries;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetWeightHistoryPageSummary;
using FoodDiary.Mediator;
using FoodDiary.Modules.Fasting.Presentation.Controllers;
using FoodDiary.Modules.Fasting.Presentation.Requests;
using FoodDiary.Modules.Fasting.Presentation.Contracts.Responses;
using FoodDiary.Modules.Fasting.Presentation.Responses;
using FoodDiary.Modules.Hydration.Presentation.Controllers;
using FoodDiary.Modules.Hydration.Presentation.Requests;
using FoodDiary.Modules.Hydration.Presentation.Contracts.Responses;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Controllers;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Responses;
using FoodDiary.Modules.Usda.Presentation.Controllers;
using FoodDiary.Modules.Usda.Presentation.Requests;
using FoodDiary.Modules.Usda.Presentation.Responses;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Requests;
using FoodDiary.Modules.BodyMetrics.Presentation.Contracts.Features.WaistEntries.Responses;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Responses;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Controllers;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Requests;
using FoodDiary.Modules.BodyMetrics.Presentation.Contracts.Features.WeightEntries.Responses;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Presentation.Api.Tests;

[ExcludeFromCodeCoverage]
public sealed class AdditionalFeatureControllerTests {
    [Fact]
    public async Task ShoppingListsController_CoversRequestedEndpoints() {
        ShoppingListModel list = CreateShoppingList();
        var userId = Guid.NewGuid();
        var listId = Guid.NewGuid();

        CapturedSender allSender = SubstituteSender.Capture(Result.Success<IReadOnlyList<ShoppingListSummaryModel>>([new ShoppingListSummaryModel(listId, "Weekly", DateTime.UtcNow, 2)]));
        ShoppingListsController allController = CreateController(new ShoppingListsController(allSender));
        Assert.IsType<List<ShoppingListSummaryHttpResponse>>(Assert.IsType<OkObjectResult>(await allController.GetPage(userId, new OffsetPaginationHttpQuery())).Value);
        Assert.Equal(userId, Assert.IsType<GetShoppingListsQuery>(allSender.Request).UserId);

        CapturedSender currentSender = SubstituteSender.Capture(Result.Success(list));
        ShoppingListsController currentController = CreateController(new ShoppingListsController(currentSender));
        Assert.IsType<ShoppingListHttpResponse>(Assert.IsType<OkObjectResult>(await currentController.GetCurrent(userId)).Value);
        Assert.Equal(userId, Assert.IsType<GetCurrentShoppingListQuery>(currentSender.Request).UserId);

        CapturedSender byIdSender = SubstituteSender.Capture(Result.Success(list));
        ShoppingListsController byIdController = CreateController(new ShoppingListsController(byIdSender));
        Assert.IsType<ShoppingListHttpResponse>(Assert.IsType<OkObjectResult>(await byIdController.GetById(listId, userId)).Value);
        Assert.Equal(listId, Assert.IsType<GetShoppingListByIdQuery>(byIdSender.Request).ShoppingListId);

        CapturedSender createSender = SubstituteSender.Capture(Result.Success(list));
        ShoppingListsController createController = CreateController(new ShoppingListsController(createSender));
        var createRequest = new CreateShoppingListHttpRequest("New", []);
        Assert.IsType<CreatedAtActionResult>(await createController.Create(userId, createRequest));
        Assert.Equal(userId, Assert.IsType<CreateShoppingListCommand>(createSender.Request).UserId);

        CapturedSender updateSender = SubstituteSender.Capture(Result.Success(list));
        ShoppingListsController updateController = CreateController(new ShoppingListsController(updateSender));
        var request = new UpdateShoppingListHttpRequest("Updated", [], new string('a', 64));
        Assert.IsType<ShoppingListHttpResponse>(Assert.IsType<OkObjectResult>(await updateController.Update(listId, userId, request)).Value);
        Assert.Equal(listId, Assert.IsType<UpdateShoppingListCommand>(updateSender.Request).ShoppingListId);

        CapturedSender deleteSender = SubstituteSender.Capture(Result.Success());
        ShoppingListsController deleteController = CreateController(new ShoppingListsController(deleteSender));
        Assert.IsType<NoContentResult>(await deleteController.Delete(listId, userId));
        Assert.Equal(listId, Assert.IsType<DeleteShoppingListCommand>(deleteSender.Request).ShoppingListId);
    }

    [Fact]
    public async Task UsdaController_CoversAllEndpoints() {
        var userId = Guid.NewGuid();
        var productId = Guid.NewGuid();
        CapturedSender searchSender = SubstituteSender.Capture(Result.Success<IReadOnlyList<UsdaFoodModel>>([new UsdaFoodModel(1, "Apple", "Fruit")]));
        UsdaController searchController = CreateController(new UsdaController(searchSender));
        IActionResult search = await searchController.Search("apple", 10);
        Assert.IsAssignableFrom<IReadOnlyList<UsdaFoodHttpResponse>>(Assert.IsType<OkObjectResult>(search).Value);
        Assert.Equal("apple", Assert.IsType<SearchUsdaFoodsQuery>(searchSender.Request).Search);

        CapturedSender detailSender = SubstituteSender.Capture(Result.Success(CreateUsdaDetail()));
        UsdaController detailController = CreateController(new UsdaController(detailSender));
        IActionResult detail = await detailController.GetDetail(123);
        Assert.IsType<UsdaFoodDetailHttpResponse>(Assert.IsType<OkObjectResult>(detail).Value);
        Assert.Equal(123, Assert.IsType<GetMicronutrientsQuery>(detailSender.Request).FdcId);

        CapturedSender linkSender = SubstituteSender.Capture(Result.Success());
        UsdaController linkController = CreateController(new UsdaController(linkSender));
        Assert.IsType<NoContentResult>(await linkController.LinkProduct(userId, productId, "seen", new LinkProductToUsdaFoodHttpRequest(123)));
        LinkProductToUsdaFoodCommand linked = Assert.IsType<LinkProductToUsdaFoodCommand>(linkSender.Request);
        Assert.Equal(123, linked.FdcId);
        Assert.Equal("seen", linked.ExpectedRevision);

        CapturedSender unlinkSender = SubstituteSender.Capture(Result.Success());
        UsdaController unlinkController = CreateController(new UsdaController(unlinkSender));
        Assert.IsType<NoContentResult>(await unlinkController.UnlinkProduct(userId, productId, "revision"));
        Assert.Equal(productId, Assert.IsType<UnlinkProductFromUsdaFoodCommand>(unlinkSender.Request).ProductId);

        DateTime date = DateTime.UtcNow.Date;
        CapturedSender dailySender = SubstituteSender.Capture(Result.Success(new DailyMicronutrientSummaryModel(date, 1, 2, [], HealthScores: null)));
        UsdaController dailyController = CreateController(new UsdaController(dailySender));
        Assert.IsType<DailyMicronutrientSummaryHttpResponse>(Assert.IsType<OkObjectResult>(await dailyController.GetDailyMicronutrients(userId, date)).Value);
        Assert.Equal(date, Assert.IsType<GetDailyMicronutrientsQuery>(dailySender.Request).Date);
    }

    [Fact]
    public async Task HydrationEntriesController_CoversRequestedEndpoints() {
        var userId = Guid.NewGuid();
        var entryId = Guid.NewGuid();
        DateTime now = new(2026, 6, 14, 8, 0, 0, DateTimeKind.Utc);
        var model = new HydrationEntryModel(entryId, now, 500);

        CapturedSender listSender = SubstituteSender.Capture(Result.Success<IReadOnlyList<HydrationEntryModel>>([model]));
        HydrationEntriesController listController = CreateHydrationController(listSender, now);
        Assert.IsType<List<HydrationEntryHttpResponse>>(Assert.IsType<OkObjectResult>(await listController.GetByDate(userId, new GetHydrationEntriesHttpQuery())).Value);
        Assert.Equal(now, Assert.IsType<GetHydrationEntriesQuery>(listSender.Request).DateUtc);

        CapturedSender dailySender = SubstituteSender.Capture(Result.Success(new HydrationDailyModel(now.Date, TotalMl: 500, GoalMl: 2000)));
        HydrationEntriesController dailyController = CreateHydrationController(dailySender, now);
        Assert.IsType<HydrationDailyHttpResponse>(Assert.IsType<OkObjectResult>(await dailyController.GetDaily(userId, new GetHydrationEntriesHttpQuery(now.Date))).Value);
        Assert.Equal(now.Date, Assert.IsType<GetHydrationDailyTotalQuery>(dailySender.Request).DateUtc);

        CapturedSender createSender = SubstituteSender.Capture(Result.Success(model));
        HydrationEntriesController createController = CreateHydrationController(createSender, now);
        Assert.IsType<HydrationEntryHttpResponse>(Assert.IsType<CreatedResult>(await createController.Create(userId, new CreateHydrationEntryHttpRequest(now, 250))).Value);
        Assert.Equal(250, Assert.IsType<CreateHydrationEntryCommand>(createSender.Request).AmountMl);

        CapturedSender updateSender = SubstituteSender.Capture(Result.Success(model));
        HydrationEntriesController updateController = CreateHydrationController(updateSender, now);
        Assert.IsType<HydrationEntryHttpResponse>(Assert.IsType<OkObjectResult>(await updateController.Update(entryId, userId, new UpdateHydrationEntryHttpRequest(now, 750))).Value);
        Assert.Equal(entryId, Assert.IsType<UpdateHydrationEntryCommand>(updateSender.Request).HydrationEntryId);

        CapturedSender deleteSender = SubstituteSender.Capture(Result.Success());
        HydrationEntriesController deleteController = CreateHydrationController(deleteSender, now);
        Assert.IsType<NoContentResult>(await deleteController.Delete(entryId, userId));
        Assert.Equal(entryId, Assert.IsType<DeleteHydrationEntryCommand>(deleteSender.Request).HydrationEntryId);
    }

    [Fact]
    public async Task WeightEntriesController_CoversRequestedEndpoints() {
        var userId = Guid.NewGuid();
        var entryId = Guid.NewGuid();
        DateTime date = DateTime.UtcNow.Date;
        var model = new WeightEntryModel(entryId, userId, date, 75.5);
        var summary = new WeightEntrySummaryModel(date.AddDays(-7), date, 75.2);

        CapturedSender allSender = SubstituteSender.Capture(Result.Success<IReadOnlyList<WeightEntryModel>>([model]));
        WeightEntriesController allController = CreateController(new WeightEntriesController(allSender));
        Assert.IsType<List<WeightEntryHttpResponse>>(Assert.IsType<OkObjectResult>(await allController.GetEntries(userId, new GetWeightEntriesHttpQuery())).Value);
        Assert.IsType<GetWeightEntriesQuery>(allSender.Request);

        CapturedSender latestSender = SubstituteSender.Capture(Result.Success<WeightEntryModel?>(model));
        WeightEntriesController latestController = CreateController(new WeightEntriesController(latestSender));
        Assert.IsType<WeightEntryHttpResponse>(Assert.IsType<OkObjectResult>(await latestController.GetLatest(userId)).Value);
        Assert.IsType<GetLatestWeightEntryQuery>(latestSender.Request);

        CapturedSender nullLatestSender = SubstituteSender.Capture(Result.Success<WeightEntryModel?>(value: null));
        WeightEntriesController nullLatestController = CreateController(new WeightEntriesController(nullLatestSender));
        Assert.IsType<NoContentResult>(await nullLatestController.GetLatest(userId));

        CapturedSender summarySender = SubstituteSender.Capture(Result.Success<IReadOnlyList<WeightEntrySummaryModel>>([summary]));
        WeightEntriesController summaryController = CreateController(new WeightEntriesController(summarySender));
        Assert.IsType<List<WeightEntrySummaryHttpResponse>>(Assert.IsType<OkObjectResult>(await summaryController.GetSummary(userId, new GetWeightSummariesHttpQuery(date.AddDays(-7), date))).Value);
        Assert.IsType<GetWeightSummariesQuery>(summarySender.Request);

        var pageModel = new WeightHistoryPageSummaryModel(
            [model],
            [summary],
            180,
            new UserDesiredWeightModel(72),
            []);
        CapturedSender pageSender = SubstituteSender.Capture(Result.Success(pageModel));
        WeightEntriesController pageController = CreateController(new WeightEntriesController(pageSender));
        var pageQuery = new GetWeightHistoryPageSummaryHttpQuery(date.AddDays(-30), date);
        Assert.IsType<WeightHistoryPageSummaryHttpResponse>(Assert.IsType<OkObjectResult>(await pageController.GetPageSummary(userId, pageQuery)).Value);
        Assert.IsType<GetWeightHistoryPageSummaryQuery>(pageSender.Request);

        CapturedSender createSender = SubstituteSender.Capture(Result.Success(model));
        WeightEntriesController createController = CreateController(new WeightEntriesController(createSender));
        Assert.IsType<CreatedResult>(await createController.Create(userId, new CreateWeightEntryHttpRequest(date, 75.5)));
        Assert.Equal(userId, Assert.IsType<CreateWeightEntryCommand>(createSender.Request).UserId);

        CapturedSender updateSender = SubstituteSender.Capture(Result.Success(model));
        WeightEntriesController updateController = CreateController(new WeightEntriesController(updateSender));
        Assert.IsType<WeightEntryHttpResponse>(Assert.IsType<OkObjectResult>(await updateController.Update(entryId, userId, new UpdateWeightEntryHttpRequest(date, 74.8), model.Revision)).Value);
        Assert.Equal(entryId, Assert.IsType<UpdateWeightEntryCommand>(updateSender.Request).WeightEntryId);

        CapturedSender deleteSender = SubstituteSender.Capture(Result.Success());
        WeightEntriesController deleteController = CreateController(new WeightEntriesController(deleteSender));
        Assert.IsType<NoContentResult>(await deleteController.Delete(entryId, userId, model.Revision));
        Assert.Equal(entryId, Assert.IsType<DeleteWeightEntryCommand>(deleteSender.Request).WeightEntryId);
    }

    [Fact]
    public async Task WaistEntriesController_CoversRequestedEndpoints() {
        var userId = Guid.NewGuid();
        var entryId = Guid.NewGuid();
        DateTime date = DateTime.UtcNow.Date;
        var model = new WaistEntryModel(entryId, userId, date, 80.5);
        var summary = new WaistEntrySummaryModel(date.AddDays(-7), date, 80.2);

        CapturedSender allSender = SubstituteSender.Capture(Result.Success<IReadOnlyList<WaistEntryModel>>([model]));
        WaistEntriesController allController = CreateController(new WaistEntriesController(allSender));
        Assert.IsType<List<WaistEntryHttpResponse>>(Assert.IsType<OkObjectResult>(await allController.GetEntries(userId, new GetWaistEntriesHttpQuery())).Value);
        Assert.IsType<GetWaistEntriesQuery>(allSender.Request);

        CapturedSender latestSender = SubstituteSender.Capture(Result.Success<WaistEntryModel?>(model));
        WaistEntriesController latestController = CreateController(new WaistEntriesController(latestSender));
        Assert.IsType<WaistEntryHttpResponse>(Assert.IsType<OkObjectResult>(await latestController.GetLatest(userId)).Value);
        Assert.IsType<GetLatestWaistEntryQuery>(latestSender.Request);

        CapturedSender nullLatestSender = SubstituteSender.Capture(Result.Success<WaistEntryModel?>(value: null));
        WaistEntriesController nullLatestController = CreateController(new WaistEntriesController(nullLatestSender));
        Assert.IsType<NoContentResult>(await nullLatestController.GetLatest(userId));

        CapturedSender summarySender = SubstituteSender.Capture(Result.Success<IReadOnlyList<WaistEntrySummaryModel>>([summary]));
        WaistEntriesController summaryController = CreateController(new WaistEntriesController(summarySender));
        Assert.IsType<List<WaistEntrySummaryHttpResponse>>(Assert.IsType<OkObjectResult>(await summaryController.GetSummary(userId, new GetWaistSummariesHttpQuery(date.AddDays(-7), date))).Value);
        Assert.IsType<GetWaistSummariesQuery>(summarySender.Request);

        var pageModel = new WaistHistoryPageSummaryModel(
            [model],
            [summary],
            180,
            new UserDesiredWaistModel(75),
            []);
        CapturedSender pageSender = SubstituteSender.Capture(Result.Success(pageModel));
        WaistEntriesController pageController = CreateController(new WaistEntriesController(pageSender));
        var pageQuery = new GetWaistHistoryPageSummaryHttpQuery(date.AddDays(-30), date);
        Assert.IsType<WaistHistoryPageSummaryHttpResponse>(Assert.IsType<OkObjectResult>(await pageController.GetPageSummary(userId, pageQuery)).Value);
        Assert.IsType<GetWaistHistoryPageSummaryQuery>(pageSender.Request);

        CapturedSender createSender = SubstituteSender.Capture(Result.Success(model));
        WaistEntriesController createController = CreateController(new WaistEntriesController(createSender));
        Assert.IsType<WaistEntryHttpResponse>(Assert.IsType<CreatedResult>(await createController.Create(userId, new CreateWaistEntryHttpRequest(date, 80.5))).Value);
        Assert.Equal(userId, Assert.IsType<CreateWaistEntryCommand>(createSender.Request).UserId);

        CapturedSender updateSender = SubstituteSender.Capture(Result.Success(model));
        WaistEntriesController updateController = CreateController(new WaistEntriesController(updateSender));
        Assert.IsType<WaistEntryHttpResponse>(Assert.IsType<OkObjectResult>(await updateController.Update(entryId, userId, new UpdateWaistEntryHttpRequest(date, 79.8), model.Revision)).Value);
        Assert.Equal(entryId, Assert.IsType<UpdateWaistEntryCommand>(updateSender.Request).WaistEntryId);

        CapturedSender deleteSender = SubstituteSender.Capture(Result.Success());
        WaistEntriesController deleteController = CreateController(new WaistEntriesController(deleteSender));
        Assert.IsType<NoContentResult>(await deleteController.Delete(entryId, userId, model.Revision));
        Assert.Equal(entryId, Assert.IsType<DeleteWaistEntryCommand>(deleteSender.Request).WaistEntryId);
    }

    [Fact]
    public async Task WeeklyCheckInController_Get_SendsQueryAndReturnsResponse() {
        var userId = Guid.NewGuid();
        var summary = new WeekSummaryModel(1, 1, 1, 1, 1, 1, 1, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 1000, 1000);
        var model = new WeeklyCheckInModel(summary, summary, new WeekTrendModel(0, 0, 0, 0, WeightChange: null, WaistChange: null, 0, 0), []);
        CapturedSender sender = SubstituteSender.Capture(Result.Success(model));
        WeeklyCheckInController controller = CreateController(new WeeklyCheckInController(sender));

        var weekStart = new DateOnly(2026, 4, 6);
        IActionResult result = await controller.Get(userId, new GetWeeklyCheckInHttpQuery(weekStart));

        Assert.IsType<WeeklyCheckInHttpResponse>(Assert.IsType<OkObjectResult>(result).Value);
        GetWeeklyCheckInQuery query = Assert.IsType<GetWeeklyCheckInQuery>(sender.Request);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(weekStart, query.WeekStart);
    }

    [Fact]
    public async Task FastingController_CoversRequestedEndpoints() {
        var userId = Guid.NewGuid();
        FastingSessionModel session = CreateFastingSession();

        CapturedSender startSender = SubstituteSender.Capture(Result.Success(session));
        FastingController startController = CreateController(new FastingController(startSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await startController.Start(userId, new StartFastingHttpRequest("Fast16Eat8"))).Value);
        Assert.IsType<StartFastingCommand>(startSender.Request);

        CapturedSender endSender = SubstituteSender.Capture(Result.Success(session));
        FastingController endController = CreateController(new FastingController(endSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await endController.End(userId, session.Id, session.DurationRevision)).Value);
        Assert.Equal(session.Id, Assert.IsType<EndFastingCommand>(endSender.Request).ExpectedSessionId);

        CapturedSender extendSender = SubstituteSender.Capture(Result.Success(session));
        FastingController extendController = CreateController(new FastingController(extendSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await extendController.ExtendDuration(userId, new ExtendActiveFastingHttpRequest(2), session.Id, 4)).Value);
        Assert.Equal(new ExtendActiveFastingCommand(userId, 2, session.Id, 4), Assert.IsType<ExtendActiveFastingCommand>(extendSender.Request));

        CapturedSender reduceSender = SubstituteSender.Capture(Result.Success(session));
        FastingController reduceController = CreateController(new FastingController(reduceSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await reduceController.ReduceDuration(userId, new ReduceActiveFastingTargetHttpRequest(1), session.Id, 4)).Value);
        Assert.Equal(new ReduceActiveFastingTargetCommand(userId, 1, session.Id, 4), Assert.IsType<ReduceActiveFastingTargetCommand>(reduceSender.Request));

        CapturedSender checkInSender = SubstituteSender.Capture(Result.Success(session));
        FastingController checkInController = CreateController(new FastingController(checkInSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await checkInController.UpdateCheckIn(userId, new UpdateFastingCheckInHttpRequest(1, 2, 3, ["headache"], "ok"), session.Id, 2)).Value);
        UpdateCurrentFastingCheckInCommand checkIn = Assert.IsType<UpdateCurrentFastingCheckInCommand>(checkInSender.Request);
        Assert.Equal(3, checkIn.MoodLevel);
        Assert.Equal(session.Id, checkIn.ExpectedSessionId);
        Assert.Equal(2, checkIn.ExpectedCheckInCount);

        CapturedSender skipSender = SubstituteSender.Capture(Result.Success(session));
        FastingController skipController = CreateController(new FastingController(skipSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await skipController.SkipCyclicDay(userId, session.Id)).Value);
        Assert.Equal(session.Id, Assert.IsType<SkipCyclicDayCommand>(skipSender.Request).ExpectedSessionId);

        CapturedSender postponeSender = SubstituteSender.Capture(Result.Success(session));
        FastingController postponeController = CreateController(new FastingController(postponeSender));
        Assert.IsType<FastingSessionHttpResponse>(Assert.IsType<OkObjectResult>(await postponeController.PostponeCyclicDay(userId, session.Id)).Value);
        Assert.Equal(session.Id, Assert.IsType<PostponeCyclicDayCommand>(postponeSender.Request).ExpectedSessionId);
    }

    [Fact]
    public async Task FastingInsightsController_CoversEndpoints() {
        var userId = Guid.NewGuid();
        var stats = new FastingStatsModel(5, 2, 18, 80, 60, DateTime.UtcNow, "tired");
        CapturedSender statsSender = SubstituteSender.Capture(Result.Success(stats));
        FastingInsightsController statsController = CreateController(new FastingInsightsController(statsSender));
        Assert.IsType<FastingStatsHttpResponse>(Assert.IsType<OkObjectResult>(await statsController.GetStats(userId)).Value);
        Assert.IsType<GetFastingStatsQuery>(statsSender.Request);

        var insights = new FastingInsightsModel([new FastingMessageModel("a", "title", "body", "neutral")], []);
        CapturedSender insightsSender = SubstituteSender.Capture(Result.Success(insights));
        FastingInsightsController insightsController = CreateController(new FastingInsightsController(insightsSender));
        Assert.IsType<FastingInsightsHttpResponse>(Assert.IsType<OkObjectResult>(await insightsController.GetInsights(userId)).Value);
        Assert.IsType<GetFastingInsightsQuery>(insightsSender.Request);
    }

    private static TController CreateController<TController>(TController controller)
        where TController : ControllerBase {
        controller.ControllerContext = new ControllerContext {
            HttpContext = new DefaultHttpContext(),
        };
        return controller;
    }

    private static HydrationEntriesController CreateHydrationController(ISender sender, DateTime utcNow) =>
        CreateController(new HydrationEntriesController(sender, new FixedTimeProvider(utcNow)));

    private static ShoppingListModel CreateShoppingList() =>
        new(Guid.NewGuid(), "Weekly", DateTime.UtcNow, []);

    private static UsdaFoodDetailModel CreateUsdaDetail() =>
        new(
            123,
            "Broccoli",
            "Vegetable",
            [new MicronutrientModel(1, "Vitamin C", "mg", 50, 90, 55.5)],
            [new UsdaFoodPortionModel(1, 1, "cup", 150, "1 cup", Modifier: null)],
            HealthScores: null);

    private static FastingSessionModel CreateFastingSession() =>
        new(
            Guid.NewGuid(),
            DateTime.UtcNow.AddHours(-1),
            EndedAtUtc: null,
            InitialPlannedDurationHours: 16,
            AddedDurationHours: 0,
            PlannedDurationHours: 16,
            Protocol: "Fast16Eat8",
            PlanType: "Intermittent",
            OccurrenceKind: "FastingWindow",
            CyclicFastDays: null,
            CyclicEatDays: null,
            CyclicEatDayFastHours: null,
            CyclicEatDayEatingWindowHours: null,
            CyclicPhaseDayNumber: null,
            CyclicPhaseDayTotal: null,
            IsCompleted: false,
            Status: "Active",
            Notes: null,
            CheckInAtUtc: null,
            HungerLevel: null,
            EnergyLevel: null,
            MoodLevel: null,
            Symptoms: [],
            CheckInNotes: null,
            CheckIns: []);

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }
}
