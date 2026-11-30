using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpAccountSupport;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpAuditStatus;
using FoodDiary.Modules.Admin.Application.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAccountSupport;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAuditStatus;
using FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpReadTests {
    [Theory]
    [InlineData(true, "fixture@example.test", "AdminMcp.InvalidActor")]
    [InlineData(false, null, "Validation.Invalid")]
    [InlineData(false, "  ", "Validation.Invalid")]
    public async Task Lookup_RejectsIncompleteRequestsWithoutReadingUsers(bool missingActor, string? email, string errorCode) {
        ISender users = Substitute.For<ISender>();
        var handler = new LookupAdminMcpUserQueryHandler(users);
        var request = new LookupAdminMcpUserQuery(missingActor ? Guid.Empty : Guid.NewGuid(), email!);

        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None), errorCode);
        Assert.Empty(users.ReceivedCalls());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Lookup_UsesTrimmedEmailAndReturnsOnlyAccountSummary(bool exists) {
        const string email = "fixture@example.test";
        var userId = UserId.New();
        DateTimeOffset expiry = new(2030, 1, 1, 0, 0, 0, TimeSpan.Zero);
        ISender users = Substitute.For<ISender>();
        using var cancellation = new CancellationTokenSource();
        var lookup = new GetUserAdministrationStateQuery(Email: email);
        users.Send(lookup, cancellation.Token).Returns(exists
            ? new UserAdministrationStateModel(userId, email, IsActive: false, IsOwner: false, SecurityVersion: 6, expiry)
            : null);
        var handler = new LookupAdminMcpUserQueryHandler(users);

        Result<AdminMcpUserModel> result = await handler.Handle(new LookupAdminMcpUserQuery(Guid.NewGuid(), $" {email} "), cancellation.Token);

        if (exists) {
            Assert.Equal(new AdminMcpUserModel(userId.Value, email, IsActive: false, expiry), ResultAssert.Success(result));
        } else {
            ResultAssert.Failure(result, UserErrors.NotFound().Code);
        }
        await users.Received(1).Send(lookup, cancellation.Token);
    }

    [Fact]
    public async Task AccountSupport_ReturnsNotFoundWhenTheAccountDisappearsAfterLookup() {
        const string email = "fixture@example.test";
        var actorId = Guid.NewGuid();
        var lookup = new LookupAdminMcpUserQuery(actorId, email);
        var account = new AdminMcpUserModel(Guid.NewGuid(), email, IsActive: true, ManualPremiumEndsAtUtc: null);
        using var cancellation = new CancellationTokenSource();
        ISender sender = Substitute.For<ISender>();
        // The lookup succeeds, but the follow-up read has no snapshot to return.
        sender.Send(lookup, cancellation.Token).Returns(Result.Success(account));
        var handler = new GetAdminMcpAccountSupportQueryHandler(sender);

        Result<AdminMcpAccountSupportModel> result = await handler.Handle(new GetAdminMcpAccountSupportQuery(actorId, email), cancellation.Token);

        ResultAssert.Failure(result, UserErrors.NotFound().Code);
        Assert.Equal(2, sender.ReceivedCalls().Count());
        await sender.Received(1).Send(lookup, cancellation.Token);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AuditStatus_UsesLatestLogAuditAndHandlesMissingRun(bool configured) {
        IAdminBugReportReader reader = Substitute.For<IAdminBugReportReader>();
        using var cancellation = new CancellationTokenSource();
        DateTimeOffset start = new(2026, 11, 30, 0, 0, 0, TimeSpan.Zero);
        DateTimeOffset end = start.AddDays(1);
        DateTimeOffset completed = end.AddMinutes(3);
        DateTimeOffset lastSuccess = start.AddMinutes(4);
        var filter = new AdminBugReportFilter(Page: 1, Limit: 1, FromUtc: null, ToUtc: null, Status: null, Search: null, Id: null, Source: "logs");
        var page = new AdminBugReportPage([], 0) {
            IsConfigured = configured,
            LatestAudit = configured
                ? new AdminAuditRunSummary(Guid.NewGuid(), start, end, end.AddMinutes(1), completed, "failed", "private detail",
                    FindingCount: 2, ContentExpired: false, IsStale: true, lastSuccess)
                : null,
        };
        reader.GetPageAsync(filter, cancellation.Token).Returns(page);
        var handler = new GetAdminMcpAuditStatusQueryHandler(reader);

        AdminMcpAuditStatusModel status = await handler.Handle(new GetAdminMcpAuditStatusQuery(), cancellation.Token);

        AdminMcpAuditStatusModel expected = configured
            ? new(IsConfigured: true, "failed", start, end, completed, lastSuccess, FindingCount: 2, IsStale: true)
            : new(IsConfigured: false, Status: null, AuditedFromUtc: null, AuditedToUtcExclusive: null, CompletedAtUtc: null,
                LastSuccessfulAtUtc: null, FindingCount: null, IsStale: null);
        Assert.Equal(expected, status);
        await reader.Received(1).GetPageAsync(filter, cancellation.Token);
    }
}
