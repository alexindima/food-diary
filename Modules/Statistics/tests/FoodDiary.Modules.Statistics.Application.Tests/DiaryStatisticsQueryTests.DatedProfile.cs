using FoodDiary.Mediator;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetDiaryStatistics;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Tests;

public sealed partial class DiaryStatisticsQueryTests {
    [Fact]
    public async Task DatedProfileFailure_DoesNotReportAnEmptyDiary() {
        var owner = UserId.New();
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(Result.Success(Profile(owner)));
        var failure = new Error("Profile.Unavailable", "Dated goals unavailable.");
        goals.GetDiaryGoalsAsync(owner, new DateOnly(2026, 3, 4), new DateOnly(2026, 3, 10), Arg.Any<CancellationToken>())
            .Returns(Result.Failure<UserDiaryGoalsModel>(failure));
        ISender sender = Substitute.For<ISender>();
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals, sender, new Clock(), new TestReadSnapshot());

        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(new GetDiaryStatisticsQuery(owner.Value, 7), CancellationToken.None);

        Assert.Equal(failure, ResultAssert.Failure(result));
        Assert.Empty(sender.ReceivedCalls());
    }
}
