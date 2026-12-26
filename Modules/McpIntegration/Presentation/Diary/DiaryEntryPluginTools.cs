using System.ComponentModel;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Hydration.Contracts.Models;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationEntries;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Queries.GetMeals;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.McpIntegration.Presentation.Diary;

[McpServerToolType]
public sealed class DiaryEntryPluginTools(ISender sender, IUserCalendarProfileReadService calendars, IHttpContextAccessor http, TimeProvider clock) {
    private const int PageSize = 10;

    [McpServerTool(Name = RecipePluginAccess.ListDiaryEntriesTool, Title = "Read FoodDiary diary entries", ReadOnly = true,
        Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.ReadDiaryEntriesScope + "\"]}]")]
    [Description("Read meals and water entries for one day. Pass the returned IDs and current values when correcting entries.")]
    public async Task<CallToolResult> ListDiaryEntriesAsync(
        CancellationToken cancellationToken,
        [Description("Local date as YYYY-MM-DD. Omit to use today in the FoodDiary account's time zone.")] DateOnly? date = null,
        int mealPage = 1, int waterPage = 1) {
        if (date is { Year: < 1900 or > 9998 } || mealPage is < 1 or > PaginationPolicy.MaxPageNumber ||
            waterPage is < 1 or > PaginationPolicy.MaxPageNumber) {
            return Error($"Use a valid local date and page numbers from 1 to {PaginationPolicy.MaxPageNumber}.");
        }

        var owner = new UserId(RecipePluginAccess.GetOwner(http.HttpContext!.User));
        Result<UserCalendarProfileModel> profile = await calendars.GetCalendarProfileAsync(owner, cancellationToken);
        if (profile.IsFailure || profile.Value.Id != owner.Value ||
            !LocalCalendar.TryResolve(profile.Value.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return Error("FoodDiary could not read the account's time zone.");
        }

        DateOnly day = date ?? LocalCalendar.DateAt(clock.GetUtcNow().UtcDateTime, zone);
        DateTime start = LocalCalendar.StartOfDayUtc(day, zone);
        DateTime end = LocalCalendar.StartOfDayUtc(day.AddDays(1), zone);
        if (start >= end) {
            return Reply(new {
                date = day,
                timeZone = zone.Id,
                mealPage,
                moreMeals = false,
                meals = Array.Empty<object>(),
                waterPage,
                moreWater = false,
                water = Array.Empty<object>(),
            });
        }

        DateTime last = end.AddTicks(-1);
        Result<PagedResponse<MealModel>> meals = await sender.Send(
            new GetMealsQuery(owner.Value, mealPage, PageSize, start, last), cancellationToken);
        if (meals.IsFailure) {
            return Error("FoodDiary could not read the meals for this day.");
        }

        // The hydration owner reads by UTC day. Intersect those daily results with the account's local date.
        List<HydrationEntryModel> entries = [];
        for (DateTime utcDate = start.Date; utcDate <= last.Date; utcDate = utcDate.AddDays(1)) {
            IReadOnlyList<HydrationEntryModel> utcEntries = await sender.Send(new ReadHydrationEntriesQuery(owner, utcDate), cancellationToken);
            entries.AddRange(utcEntries.Where(entry => entry.TimestampUtc >= start && entry.TimestampUtc < end));
        }

        return Reply(new {
            date = day,
            timeZone = zone.Id,
            mealPage,
            moreMeals = mealPage < meals.Value.TotalPages,
            meals = meals.Value.Data.Select(meal => new {
                meal.Id,
                timestamp = ToLocalInstant(meal.Date, zone),
                meal.MealType,
                caloriesKcal = meal.TotalCalories,
                meal.IsNutritionAutoCalculated,
                items = meal.Items.Select(static item => new {
                    item.Id,
                    name = item.ProductName ?? item.RecipeName,
                    item.Amount,
                    unit = item.RecipeId.HasValue ? "servings" : item.ProductBaseUnit,
                    kind = "saved",
                }).Concat(meal.AiSessions.SelectMany(static session => session.Items)
                    .Where(static item => !string.Equals(item.Resolution, "Rejected", StringComparison.Ordinal))
                    .Select(static item => new {
                        item.Id,
                        name = (string?)(item.NameLocal ?? item.NameEn),
                        item.Amount,
                        unit = (string?)item.Unit,
                        kind = "estimate",
                    })),
            }),
            waterPage,
            moreWater = waterPage * PageSize < entries.Count,
            water = entries.OrderByDescending(static entry => entry.TimestampUtc).ThenByDescending(static entry => entry.Id)
                .Skip((waterPage - 1) * PageSize).Take(PageSize).Select(entry => new {
                    entry.Id,
                    timestamp = ToLocalInstant(entry.TimestampUtc, zone),
                    entry.AmountMl,
                }),
        });
    }

    private static DateTimeOffset ToLocalInstant(DateTime instant, TimeZoneInfo zone) =>
        TimeZoneInfo.ConvertTime(new DateTimeOffset(DateTime.SpecifyKind(instant, DateTimeKind.Utc)), zone);

    private static CallToolResult Reply(object value) {
        JsonElement payload = JsonSerializer.SerializeToElement(value, JsonSerializerOptions.Web);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static CallToolResult Error(string message) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = message }],
    };
}
