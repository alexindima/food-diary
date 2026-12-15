using FoodDiary.Modules.BodyMetrics.Presentation.Mappings.Features.WeightEntries.Mappings;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Mappings;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.CreateWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.DeleteWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.UpdateWeightEntry;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetLatestWeightEntry;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetWeightEntries;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetWeightSummaries;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Queries.GetWeightHistoryPageSummary;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Requests;
using FoodDiary.Modules.BodyMetrics.Presentation.Contracts.Features.WeightEntries.Responses;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Responses;
using FoodDiary.Modules.Users.Presentation.Contracts.Responses;

namespace FoodDiary.Modules.BodyMetrics.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class WeightEntryHttpMappingsTests {
    [Fact]
    public void CreateRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);
        var request = new CreateWeightEntryHttpRequest(date, 75.5);

        CreateWeightEntryCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(date, command.Date),
            () => Assert.Equal(75.5, command.WeightKg));
    }

    [Fact]
    public void UpdateRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var entryId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);
        var request = new UpdateWeightEntryHttpRequest(date, 74.8);

        UpdateWeightEntryCommand command = request.ToCommand(userId, entryId, "revision");
        Assert.Equal("revision", command.ExpectedRevision);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(entryId, command.WeightEntryId),
            () => Assert.Equal(date, command.Date),
            () => Assert.Equal(74.8, command.WeightKg));
    }

    [Fact]
    public void ToDeleteCommand_MapsUserIdAndEntryId() {
        var userId = Guid.NewGuid();
        var entryId = Guid.NewGuid();

        DeleteWeightEntryCommand command = entryId.ToDeleteCommand(userId, "revision");
        Assert.Equal("revision", command.ExpectedRevision);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(entryId, command.WeightEntryId);
    }

    [Fact]
    public void ToLatestQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetLatestWeightEntryQuery query = userId.ToLatestQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void GetWeightEntriesHttpQuery_ToQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        DateTime from = DateTime.UtcNow.AddDays(-30);
        DateTime to = DateTime.UtcNow;
        var httpQuery = new GetWeightEntriesHttpQuery(from, to, 10, "asc");

        GetWeightEntriesQuery query = httpQuery.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(from, query.DateFrom),
            () => Assert.Equal(to, query.DateTo),
            () => Assert.Equal(10, query.Limit),
            () => Assert.False(query.Descending));
    }

    [Fact]
    public void GetWeightEntriesHttpQuery_ToQuery_DefaultSortIsDescending() {
        var userId = Guid.NewGuid();
        var httpQuery = new GetWeightEntriesHttpQuery();

        GetWeightEntriesQuery query = httpQuery.ToQuery(userId);

        Assert.True(query.Descending);
    }

    [Fact]
    public void GetWeightSummariesHttpQuery_ToQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        DateTime from = DateTime.UtcNow.AddDays(-30);
        DateTime to = DateTime.UtcNow;
        var httpQuery = new GetWeightSummariesHttpQuery(from, to, 7);

        GetWeightSummariesQuery query = httpQuery.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(from, query.DateFrom),
            () => Assert.Equal(to, query.DateTo),
            () => Assert.Equal(7, query.QuantizationDays));
    }

    [Fact]
    public void GetWeightHistoryPageSummaryHttpQuery_ToQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        DateTime from = new(2026, 7, 1, 0, 0, 0, DateTimeKind.Utc);
        DateTime to = from.AddDays(30);
        var httpQuery = new GetWeightHistoryPageSummaryHttpQuery(from, to, 5, 250);

        GetWeightHistoryPageSummaryQuery query = httpQuery.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(from, query.DateFrom),
            () => Assert.Equal(to, query.DateTo),
            () => Assert.Equal(5, query.QuantizationDays),
            () => Assert.Equal(250, query.EntriesLimit));
    }

    [Fact]
    public void WeightEntryModel_ToHttpResponse_MapsAllFields() {
        var id = Guid.NewGuid();
        var userId = Guid.NewGuid();
        DateTime date = DateTime.UtcNow.Date;
        var model = new WeightEntryModel(id, userId, date, 75.5);

        WeightEntryHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(id, response.Id),
            () => Assert.Equal(userId, response.UserId),
            () => Assert.Equal(date, response.Date),
            () => Assert.Equal(75.5, response.WeightKg));
    }

    [Fact]
    public void WeightEntrySummaryModel_ToHttpResponse_MapsAllFields() {
        DateTime from = DateTime.UtcNow.AddDays(-7);
        DateTime to = DateTime.UtcNow;
        var model = new WeightEntrySummaryModel(from, to, 75.2);

        WeightEntrySummaryHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(from, response.StartDate),
            () => Assert.Equal(to, response.EndDate),
            () => Assert.Equal(75.2, response.AverageWeightKg));
    }

    [Fact]
    public void WeightHistoryPageSummaryModel_ToHttpResponse_MapsNestedContract() {
        var userId = Guid.NewGuid();
        var entryId = Guid.NewGuid();
        var goalId = Guid.NewGuid();
        DateTime date = new(2026, 7, 1, 0, 0, 0, DateTimeKind.Utc);
        var model = new WeightHistoryPageSummaryModel(
            [new WeightEntryModel(entryId, userId, date, 75.5)],
            [new WeightEntrySummaryModel(date, date.AddDays(3), 75.2)],
            180,
            new UserDesiredWeightModel(72, 81.5, date),
            [new WeightGoalHistoryModel(goalId, 72, 81.5, 80, date, date.AddDays(10), "Cancelled")]);

        WeightHistoryPageSummaryHttpResponse response = model.ToHttpResponse();

        WeightEntryHttpResponse entry = Assert.Single(response.Entries);
        WeightEntrySummaryHttpResponse summary = Assert.Single(response.Summary);
        WeightGoalHistoryHttpResponse history = Assert.Single(response.GoalHistory);
        Assert.Multiple(
            () => Assert.Equal(entryId, entry.Id),
            () => Assert.Equal(75.2, summary.AverageWeightKg),
            () => Assert.Equal(180, response.HeightCm),
            () => Assert.Equal(72, response.Goal.DesiredWeightKg),
            () => Assert.Equal(goalId, history.Id),
            () => Assert.Equal("Cancelled", history.Status));
    }
}
