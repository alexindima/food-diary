using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginEvents;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginSummary;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetLoginEvents;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetLoginDeviceSummary;
using FoodDiary.Testing;
using FoodDiary.Application.Contracts.Common.Models;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class UserLoginActivityFeatureTests {
    [Fact]
    public async Task GetAdminUserLoginEvents_MasksIpAddressAndNormalizesPaging() {
        IReadOnlyList<UserLoginEventReadModel> items = [
            new UserLoginEventReadModel(
                Guid.NewGuid(),
                Guid.NewGuid(),
                "user@example.com",
                "password",
                "203.0.113.42",
                "Mozilla/5.0 Chrome/125.0.0.0",
                "Chrome",
                "125.0.0.0",
                "Windows",
                "Desktop",
                new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc)),
        ];
        IUserLoginEventQuery repository = CreatePagedRepository(items, 42,
            out Func<(int Page, int Limit, string? Search, UserLoginEventSort Sort)> getLastPaged);
        GetAdminUserLoginEventsQueryHandler handler = new(RequestTestSender.Create(new GetLoginEventsQueryHandler(repository), new GetLoginDeviceSummaryQueryHandler(repository)));

        Result<PagedResponse<AdminUserLoginEventModel>> result = await handler.Handle(
            new GetAdminUserLoginEventsQuery(Page: 0, Limit: 500, UserId: null, Search: "chrome", Sort: UserLoginEventSort.DeviceDescending),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, getLastPaged().Page);
        Assert.Equal(20, getLastPaged().Limit);
        Assert.Equal("chrome", getLastPaged().Search);
        Assert.Equal(UserLoginEventSort.DeviceDescending, getLastPaged().Sort);
        Assert.Equal(3, result.Value.TotalPages);
        Assert.Equal(42, result.Value.TotalItems);
        Assert.Equal("203.0.113.0", Assert.Single(result.Value.Data).MaskedIpAddress);
    }

    [Fact]
    public async Task GetAdminUserLoginEvents_MasksIpv6Address() {
        IReadOnlyList<UserLoginEventReadModel> items = [
            new UserLoginEventReadModel(
                Guid.NewGuid(),
                Guid.NewGuid(),
                "user@example.com",
                "password",
                "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
                UserAgent: null,
                BrowserName: null,
                BrowserVersion: null,
                OperatingSystem: null,
                DeviceType: null,
                new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc)),
        ];
        IUserLoginEventQuery repository = CreatePagedRepository(items, 1, out _);
        GetAdminUserLoginEventsQueryHandler handler = new(RequestTestSender.Create(new GetLoginEventsQueryHandler(repository), new GetLoginDeviceSummaryQueryHandler(repository)));

        Result<PagedResponse<AdminUserLoginEventModel>> result = await handler.Handle(
            new GetAdminUserLoginEventsQuery(Page: 1, Limit: 20, UserId: null, Search: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("2001:0db8:85a3:0000:0000", Assert.Single(result.Value.Data).MaskedIpAddress);
    }

    [Fact]
    public async Task GetAdminUserLoginEvents_WithBlankIpAddress_ReturnsNullMaskedIpAddress() {
        IReadOnlyList<UserLoginEventReadModel> items = [
            new UserLoginEventReadModel(
                Guid.NewGuid(),
                Guid.NewGuid(),
                "user@example.com",
                "password",
                "   ",
                UserAgent: null,
                BrowserName: null,
                BrowserVersion: null,
                OperatingSystem: null,
                DeviceType: null,
                new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc)),
        ];
        IUserLoginEventQuery repository = CreatePagedRepository(items, 1, out _);
        GetAdminUserLoginEventsQueryHandler handler = new(RequestTestSender.Create(new GetLoginEventsQueryHandler(repository), new GetLoginDeviceSummaryQueryHandler(repository)));

        Result<PagedResponse<AdminUserLoginEventModel>> result = await handler.Handle(
            new GetAdminUserLoginEventsQuery(Page: 1, Limit: 20, UserId: null, Search: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(Assert.Single(result.Value.Data).MaskedIpAddress);
    }

    [Fact]
    public async Task GetAdminUserLoginSummary_ReturnsRepositorySummary() {
        var fromUtc = new DateTime(2030, 3, 1, 0, 0, 0, DateTimeKind.Utc);
        var toUtc = new DateTime(2030, 3, 31, 23, 59, 59, DateTimeKind.Utc);
        var lastSeenAtUtc = new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc);
        IReadOnlyList<UserLoginDeviceSummaryModel> summaryItems = [
            new UserLoginDeviceSummaryModel("device:Desktop", 7, lastSeenAtUtc),
        ];
        IUserLoginEventQuery repository = CreateSummaryRepository(summaryItems, out Func<(DateTime? FromUtc, DateTime? ToUtc)> getLastSummary);
        GetAdminUserLoginSummaryQueryHandler handler = new(RequestTestSender.Create(new GetLoginEventsQueryHandler(repository), new GetLoginDeviceSummaryQueryHandler(repository)));

        Result<IReadOnlyList<AdminUserLoginDeviceSummaryModel>> result = await handler.Handle(new GetAdminUserLoginSummaryQuery(fromUtc, toUtc), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(fromUtc, getLastSummary().FromUtc);
        Assert.Equal(toUtc, getLastSummary().ToUtc);
        AdminUserLoginDeviceSummaryModel item = Assert.Single(result.Value);
        Assert.Equal("device:Desktop", item.Key);
        Assert.Equal(7, item.Count);
        Assert.Equal(lastSeenAtUtc, item.LastSeenAtUtc);
    }

    private static IUserLoginEventQuery CreatePagedRepository(
        IReadOnlyList<UserLoginEventReadModel> items,
        int totalItems,
        out Func<(int Page, int Limit, string? Search, UserLoginEventSort Sort)> getLastPaged) {
        IUserLoginEventQuery repository = Substitute.For<IUserLoginEventQuery>();
        (int Page, int Limit, string? Search, UserLoginEventSort Sort) lastPaged = (0, 0, null, UserLoginEventSort.LoggedInDescending);
        repository
            .GetPagedAsync(
                Arg.Do<int>(page => lastPaged.Page = page),
                Arg.Do<int>(limit => lastPaged.Limit = limit),
                Arg.Any<Guid?>(),
                Arg.Do<string?>(search => lastPaged.Search = search),
                Arg.Any<CancellationToken>(), sort: Arg.Do<UserLoginEventSort>(sort => lastPaged.Sort = sort))
            .Returns(Task.FromResult((items, totalItems)));
        getLastPaged = () => lastPaged;
        return repository;
    }

    private static IUserLoginEventQuery CreateSummaryRepository(
        IReadOnlyList<UserLoginDeviceSummaryModel> items,
        out Func<(DateTime? FromUtc, DateTime? ToUtc)> getLastSummary) {
        IUserLoginEventQuery repository = Substitute.For<IUserLoginEventQuery>();
        (DateTime? FromUtc, DateTime? ToUtc) lastSummary = (null, null);
        repository
            .GetDeviceSummaryAsync(
                Arg.Do<DateTime?>(fromUtc => lastSummary.FromUtc = fromUtc),
                Arg.Do<DateTime?>(toUtc => lastSummary.ToUtc = toUtc),
                Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(items));
        getLastSummary = () => lastSummary;
        return repository;
    }
}
