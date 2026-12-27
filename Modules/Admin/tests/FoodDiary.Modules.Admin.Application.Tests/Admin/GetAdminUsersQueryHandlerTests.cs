using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class GetAdminUsersQueryHandlerTests {
    [Fact]
    public async Task GetAdminUsersQueryHandler_NormalizesPagingAndCalculatesTotalPages() {
        IAdminUserPageReader reader = Substitute.For<IAdminUserPageReader>();
        reader.GetPageAsync(Arg.Is<AdminUserPageRequest>(r =>
                r.Page == 1 && r.Limit == 20 && string.Equals(r.Search, "alex", StringComparison.Ordinal) &&
                r.Status == UserAccountStatusFilter.Active && r.Feedback == null && !r.ExpiredTrialWithoutSubscriptionOnly),
                Arg.Any<CancellationToken>())
            .Returns(new AdminUserPage([], 41, new Dictionary<UserId, AdminUserPremiumAccessReadModel>()));
        GetAdminUsersQueryHandler handler = new(reader, TimeProvider.System);

        Result<PagedResponse<AdminUserModel>> result = await handler.Handle(
            new GetAdminUsersQuery(0, 500, "alex", UserAccountStatusFilter.Active),
            CancellationToken.None);

        PagedResponse<AdminUserModel> response = ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(1, response.Page),
            () => Assert.Equal(20, response.Limit),
            () => Assert.Equal(3, response.TotalPages),
            () => Assert.Equal(41, response.TotalItems));
    }

    [Fact]
    public async Task GetAdminUsersQueryHandler_ForwardsBothCriteriaAlongsideExistingFilters() {
        var nowUtc = new DateTime(2032, 1, 31, 12, 0, 0, DateTimeKind.Utc);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(nowUtc));
        IAdminUserPageReader reader = Substitute.For<IAdminUserPageReader>();
        var filter = new UserAdministrationFilter(Role: "Admin", IncludedUserIds: [UserId.New()]);
        var expectedQuery = new AdminUserPageRequest("alex", 2, 20, UserAccountStatusFilter.All, filter, nowUtc,
            new AdminDiaryFeedbackCriteria(nowUtc, nowUtc.AddDays(-30), nowUtc.AddDays(-7), 2), ExpiredTrialWithoutSubscriptionOnly: true);
        reader.GetPageAsync(expectedQuery, CancellationToken.None)
            .Returns(new AdminUserPage([], 1, new Dictionary<UserId, AdminUserPremiumAccessReadModel>()));
        var handler = new GetAdminUsersQueryHandler(reader, clock);

        Result<PagedResponse<AdminUserModel>> result = await handler.Handle(
            new GetAdminUsersQuery(2, 20, "alex", UserAccountStatusFilter.All, filter, FeedbackCandidatesOnly: true, ExpiredTrialWithoutSubscriptionOnly: true),
            CancellationToken.None);

        PagedResponse<AdminUserModel> response = ResultAssert.Success(result);
        Assert.Equal(1, response.TotalItems);
        await reader.Received(1).GetPageAsync(expectedQuery, CancellationToken.None);
    }
}
