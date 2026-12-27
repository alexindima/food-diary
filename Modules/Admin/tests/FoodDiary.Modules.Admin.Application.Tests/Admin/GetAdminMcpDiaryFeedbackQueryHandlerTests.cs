using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpDiaryFeedback;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpDiaryFeedback;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class GetAdminMcpDiaryFeedbackQueryHandlerTests {
    [Theory]
    [InlineData(false, null, 1)]
    [InlineData(true, "  ", 1)]
    [InlineData(true, null, 0)]
    [InlineData(true, "a@example.com", 11)]
    public async Task InvalidRequest_DoesNotQueryAccounts(bool actor, string? email, int limit) {
        IAdminUserDiaryActivityReader diary = Substitute.For<IAdminUserDiaryActivityReader>();
        var handler = new GetAdminMcpDiaryFeedbackQueryHandler(diary, TimeProvider.System);
        var request = new GetAdminMcpDiaryFeedbackQuery(actor ? Guid.NewGuid() : Guid.Empty, email, limit);

        Assert.True((await handler.Handle(request, CancellationToken.None)).IsFailure);
        Assert.Empty(diary.ReceivedCalls());
    }

    [Fact]
    public async Task EmailLookup_ReportsReceiptAndEligibilityWithoutApplyingBatchFilters() {
        IAdminUserDiaryActivityReader diary = Substitute.For<IAdminUserDiaryActivityReader>();
        var handler = new GetAdminMcpDiaryFeedbackQueryHandler(diary, TimeProvider.System);
        const string email = "person@example.com";
        var request = new GetAdminMcpDiaryFeedbackQuery(Guid.NewGuid(), email, 1);
        Assert.True((await handler.Handle(request, CancellationToken.None)).IsFailure);

        diary.FindFeedbackAccountAsync(email, Arg.Any<DateTime>(), CancellationToken.None)
            .Returns(new AdminDiaryFeedbackAccount(UserId.New(), email, "ru", IsContactable: false, TrialEndsAtUtc: null, LastActiveAtUtc: null,
                new AdminUserDiaryActivity(3, 2, LastMealAddedAtUtc: null), AlreadyRequested: true, ExpiredTrialWithoutSubscription: false));
        AdminMcpDiaryFeedbackModel account = Assert.Single((await handler.Handle(request, CancellationToken.None)).Value);
        Assert.True(account.AlreadyRequested);
        Assert.False(account.ExpiredTrialWithoutSubscription);
        Assert.False(account.IsContactable);
        Assert.Equal(3, account.DiaryEntryCount);
        Assert.Equal(2, account.DiaryActiveDayCount);
    }
}
