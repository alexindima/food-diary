using FoodDiary.Modules.ContentReports.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.ContentReports.Domain.Entities;
using FoodDiary.Modules.ContentReports.Domain.Contracts.Enums;
using FoodDiary.Modules.ContentReports.Application.Models;
using FoodDiary.Modules.ContentReports.Application.Commands.CreateContentReport;
using FoodDiary.Modules.ContentReports.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.ContentReports.Application.Tests;

[ExcludeFromCodeCoverage]
public class ContentReportsFeatureTests {
    [Fact]
    public async Task CreateContentReport_WithValidData_Succeeds() {
        IContentReportWriteRepository repository = CreateContentReportRepository();
        CreateContentReportCommandHandler handler = CreateHandler(repository);

        Result<ContentReportModel> result = await handler.Handle(
            new CreateContentReportCommand(Guid.NewGuid(), "Recipe", Guid.NewGuid(), "Spam content"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Pending", result.Value.Status);
        Assert.Equal("Spam content", result.Value.Reason);
        Assert.Equal("Recipe", result.Value.TargetType);
    }

    [Fact]
    public async Task CreateContentReport_WhenAlreadyReported_ReturnsFailure() {
        var userId = Guid.NewGuid();
        var targetId = Guid.NewGuid();
        IContentReportWriteRepository repository = CreateContentReportRepository((new UserId(userId), ReportTargetType.Recipe, targetId));

        CreateContentReportCommandHandler handler = CreateHandler(repository);
        Result<ContentReportModel> result = await handler.Handle(
            new CreateContentReportCommand(userId, "Recipe", targetId, "Spam"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AlreadyReported", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CreateContentReport_WithNullUserId_ReturnsFailure() {
        CreateContentReportCommandHandler handler = CreateHandler(CreateContentReportRepository());

        Result<ContentReportModel> result = await handler.Handle(
            new CreateContentReportCommand(UserId: null, "Recipe", Guid.NewGuid(), "Spam"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateContentReport_WithInvalidTargetType_ReturnsValidationFailure() {
        CreateContentReportCommandHandler handler = CreateHandler(CreateContentReportRepository());

        Result<ContentReportModel> result = await handler.Handle(
            new CreateContentReportCommand(Guid.NewGuid(), "Unknown", Guid.NewGuid(), "Spam"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task CreateContentReport_WhenTargetDoesNotExist_ReturnsNotFoundWithoutPersisting() {
        IContentReportWriteRepository repository = CreateContentReportRepository();
        IContentReportTargetReadService targetReadService = Substitute.For<IContentReportTargetReadService>();
        CreateContentReportCommandHandler handler = new(
            repository,
            targetReadService,
            Substitute.For<ICurrentUserAccessService>());

        Result<ContentReportModel> result = await handler.Handle(
            new CreateContentReportCommand(Guid.NewGuid(), "Comment", Guid.NewGuid(), "Spam"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("ContentReport.TargetNotFound", result.Error.Code);
        await repository.DidNotReceive().AddAsync(Arg.Any<ContentReport>(), Arg.Any<CancellationToken>());
    }

    private static CreateContentReportCommandHandler CreateHandler(IContentReportWriteRepository repository) {
        IContentReportTargetReadService targetReadService = Substitute.For<IContentReportTargetReadService>();
        targetReadService
            .IsReportableAsync(Arg.Any<UserId>(), Arg.Any<ReportTarget>(), Arg.Any<CancellationToken>())
            .Returns(_ => true);
        return new CreateContentReportCommandHandler(repository, targetReadService, Substitute.For<ICurrentUserAccessService>());
    }

    private static IContentReportWriteRepository CreateContentReportRepository(
        params (UserId UserId, ReportTargetType TargetType, Guid TargetId)[] reported) {
        HashSet<(UserId UserId, ReportTargetType TargetType, Guid TargetId)> reportedSet = [.. reported];
        IContentReportWriteRepository repository = Substitute.For<IContentReportWriteRepository>();
        repository
            .AddAsync(Arg.Any<ContentReport>(), Arg.Any<CancellationToken>())
            .Returns(call => Task.FromResult(call.ArgAt<ContentReport>(0)));
        repository.HasUserReportedAsync(Arg.Any<UserId>(), Arg.Any<ReportTarget>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.ArgAt<UserId>(0);
                ReportTargetType targetType = call.ArgAt<ReportTarget>(1).Kind;
                Guid targetId = call.ArgAt<ReportTarget>(1).Id;
                return Task.FromResult(reportedSet.Contains((userId, targetType, targetId)));
            });

        return repository;
    }
}
