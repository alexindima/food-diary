using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Queries.GetUsersForAdministration;
using FoodDiary.Modules.Users.Contracts.Queries.GetFilteredUsersForAdministration;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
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
        ISender readService = Substitute.For<ISender>();
        readService.Send(new GetUsersForAdministrationQuery(Search: "alex", Page: 1, Limit: 20, Status: UserAccountStatusFilter.Active), Arg.Any<CancellationToken>())
            .Returns((Array.Empty<UserAdminReadModel>(), 41));
        IAdminUserDiaryActivityReader diaryReader = Substitute.For<IAdminUserDiaryActivityReader>();
        IAdminUserPremiumAccessReader premiumReader = Substitute.For<IAdminUserPremiumAccessReader>();
        GetAdminUsersQueryHandler handler = new(readService, diaryReader, premiumReader, TimeProvider.System);

        Result<PagedResponse<AdminUserModel>> result = await handler.Handle(
            new GetAdminUsersQuery(0, 500, "alex", UserAccountStatusFilter.Active),
            CancellationToken.None);

        PagedResponse<AdminUserModel> response = ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(1, response.Page),
            () => Assert.Equal(20, response.Limit),
            () => Assert.Equal(3, response.TotalPages),
            () => Assert.Equal(41, response.TotalItems));
        Assert.Empty(diaryReader.ReceivedCalls());
        Assert.Empty(premiumReader.ReceivedCalls());
    }

    [Fact]
    public async Task GetAdminUsersQueryHandler_AppliesCandidateIdsAlongsideExistingFilters() {
        var nowUtc = new DateTime(2032, 1, 31, 12, 0, 0, DateTimeKind.Utc);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(nowUtc));
        UserId[] candidateIds = [UserId.New()];
        ISender readService = Substitute.For<ISender>();
        IAdminUserDiaryActivityReader diaryReader = Substitute.For<IAdminUserDiaryActivityReader>();
        diaryReader.GetFeedbackCandidateIdsAsync(nowUtc.AddDays(-30), nowUtc.AddDays(-7), 2, CancellationToken.None)
            .Returns(candidateIds);
        var filter = new UserAdministrationFilter(Role: "Admin");
        var expectedQuery = new GetFilteredUsersForAdministrationQuery("alex", 2, 20, UserAccountStatusFilter.All,
            filter with { IncludedUserIds = candidateIds });
        readService.Send(expectedQuery, CancellationToken.None).Returns((Array.Empty<UserAdminReadModel>(), 1));
        var handler = new GetAdminUsersQueryHandler(readService, diaryReader, Substitute.For<IAdminUserPremiumAccessReader>(), clock);

        Result<PagedResponse<AdminUserModel>> result = await handler.Handle(
            new GetAdminUsersQuery(2, 20, "alex", UserAccountStatusFilter.All, filter, FeedbackCandidatesOnly: true),
            CancellationToken.None);

        PagedResponse<AdminUserModel> response = ResultAssert.Success(result);
        Assert.Equal(1, response.TotalItems);
        await readService.Received(1).Send(expectedQuery, CancellationToken.None);
    }
}
