using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.Events;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;
using FoodDiary.Modules.Dietologist.Application.Commands.MarkRecommendationRead;
using FoodDiary.Modules.Dietologist.Application.EventHandlers;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

public partial class DietologistFeatureTests {

    [Fact]
    public async Task CreateRecommendation_WithNullUserId_ReturnsFailure() {
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler();

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(UserId: null, Guid.NewGuid(), "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateRecommendation_WhenNoAccess_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(userRepository: userRepo);

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, Guid.NewGuid(), "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateRecommendation_WhenDietologistLoadFailsAfterAccessCheck_ReturnsFailure() {
        var dietologistId = UserId.New();
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(
            userRepository: CreateAccessCheckedFailingDietologistUserContext(dietologistId));

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, Guid.NewGuid(), "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task CreateRecommendation_WithEmptyClientUserId_ReturnsValidationFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(userRepository: userRepo);

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, Guid.Empty, "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("ClientUserId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CreateRecommendation_WhenDietologistDeleted_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(CreateAcceptedInvitation(clientId, dietologistId));

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(dietologistId, "diet@example.com"));

        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(invitationRepository: invRepo, userRepository: userRepo);

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, clientId.Value, "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CreateRecommendation_WithAccess_Succeeds() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var recRepo = new InMemoryRecommendationRepository();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(invRepo, recRepo, userRepo);

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, clientId.Value, "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Eat more veggies", result.Value.Text);
        Recommendation recommendation = Assert.Single(recRepo.Added);
        RecommendationCreatedDomainEvent domainEvent = Assert.IsType<RecommendationCreatedDomainEvent>(
            Assert.Single(recommendation.DomainEvents));
        Assert.Equal(dietologistId, domainEvent.DietologistUserId);
        Assert.Equal(clientId, domainEvent.ClientUserId);
    }

    [Fact]
    public async Task CreateRecommendation_WhenDietologistBecomesUnavailableAfterAccessCheck_StillRaisesEvent() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var userRepo = new SequenceUserRepository(CreateUser(dietologistId, "diet@example.com"), null);
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(
            invitationRepository: invRepo,
            userRepository: userRepo);

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, clientId.Value, "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Success(result);
    }

    [Fact]
    public async Task CreateRecommendation_WithSelectedSharedCategories_Succeeds() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var limitedPermissions = new DietologistPermissions(
            ShareMeals: true,
            ShareStatistics: true,
            ShareWeight: true,
            ShareWaist: true,
            ShareGoals: true,
            ShareHydration: true,
            ShareProfile: false,
            ShareFasting: true);
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId, limitedPermissions);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);
        var recRepo = new InMemoryRecommendationRepository();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(
            invitationRepository: invRepo,
            recommendationRepository: recRepo,
            userRepository: userRepo);

        Result<RecommendationModel> result = await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, clientId.Value, "Eat more veggies"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(invitation.Id, Assert.Single(recRepo.Added).InvitationId);
    }

    [Fact]
    public async Task CreateRecommendation_WithAnAcceptedRelationshipButNoSharedCategories_DoesNotWrite() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invitations = new InMemoryInvitationRepository();
        invitations.Seed(CreateAcceptedInvitation(clientId, dietologistId, new DietologistPermissions(
            ShareMeals: false, ShareStatistics: false, ShareWeight: false, ShareWaist: false,
            ShareGoals: false, ShareHydration: false, ShareProfile: false, ShareFasting: false)));
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(dietologistId, "dietologist@example.test"));
        var recommendations = new InMemoryRecommendationRepository();
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(invitations, recommendations, users);

        Error error = ResultAssert.Failure(await handler.Handle(
            new CreateRecommendationCommand(dietologistId.Value, clientId.Value, "Private recommendation"), CancellationToken.None));

        Assert.Equal(ErrorKind.Forbidden, error.Kind);
        Assert.Empty(recommendations.Added);
    }

    [Fact]
    public async Task CreateRecommendation_LinksOnlyAnOwnedMealAfterCheckingTheSharingPermissionAsync() {
        var provider = UserId.New();
        var client = UserId.New();
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(provider));
        var invitations = new InMemoryInvitationRepository();
        DietologistInvitation invitation = CreateAcceptedInvitation(client, provider, new DietologistPermissions(ShareMeals: false));
        invitations.Seed(invitation);
        var recommendations = new InMemoryRecommendationRepository();
        IRecommendationReadModelRepository reader = Substitute.For<IRecommendationReadModelRepository>();
        CreateRecommendationCommandHandler handler = CreateRecommendationHandler(invitations, recommendations, users, reader);
        var mealId = Guid.NewGuid();
        var command = new CreateRecommendationCommand(provider.Value, client.Value, "Lunch", mealId);

        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None), "Dietologist.PermissionDenied");
        await reader.DidNotReceiveWithAnyArgs().GetMealDateAsync(default, default, default);
        invitation.UpdatePermissions(DietologistPermissions.AllEnabled);
        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None), "Validation.Invalid");
        Assert.Empty(recommendations.Added);

        var date = new DateOnly(2026, 12, 12);
        reader.GetMealDateAsync(client, mealId, Arg.Any<CancellationToken>()).Returns(date);
        RecommendationModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        Recommendation stored = Assert.Single(recommendations.Added);
        Assert.Multiple(
            () => Assert.Equal(mealId, stored.LinkedMealId?.Value),
            () => Assert.Equal(invitation.Id, stored.InvitationId),
            () => Assert.Equal(mealId, result.LinkedMealId),
            () => Assert.Equal(date, result.LinkedMealDate));
    }

    [Fact]
    public async Task MarkRecommendationRead_ProviderMustSeeTheCurrentReplyUnderTheOriginalInvitationAsync() {
        var provider = UserId.New();
        var client = UserId.New();
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(provider));
        var invitations = new InMemoryInvitationRepository();
        DietologistInvitation invitation = CreateAcceptedInvitation(client, provider);
        invitations.Seed(invitation);
        var thread = Recommendation.Create(provider, client, "Lunch", invitation.Id);
        var recommendations = new InMemoryRecommendationRepository();
        recommendations.Seed(thread);
        IRecommendationCommentReadModelRepository comments = Substitute.For<IRecommendationCommentReadModelRepository>();
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(recommendations, users, comments, invitations);
        var head = RecommendationCommentId.New();
        var reply = RecommendationCommentId.New();
        comments.GetVisibleReplyAsync(thread.Id, client, head, Arg.Any<CancellationToken>()).Returns(reply);
        var mark = new MarkRecommendationReadCommand(provider.Value, thread.Id.Value);
        ResultAssert.Success(await handler.Handle(mark, CancellationToken.None));
        ResultAssert.Success(await handler.Handle(mark with { LastCommentId = Guid.NewGuid() }, CancellationToken.None));
        Assert.Null(thread.LastReadClientReplyId);

        ResultAssert.Success(await handler.Handle(mark with { LastCommentId = head.Value }, CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal(reply, thread.LastReadClientReplyId),
            () => Assert.Null(thread.LastReadReplyId),
            () => Assert.Null(thread.ReadAtUtc),
            () => Assert.False(thread.IsRead));

        invitation.Revoke();
        invitations.Seed(CreateAcceptedInvitation(client, provider));
        comments.GetVisibleReplyAsync(thread.Id, client, head, Arg.Any<CancellationToken>()).Returns(RecommendationCommentId.New());
        ResultAssert.Failure(await handler.Handle(mark with { LastCommentId = head.Value }, CancellationToken.None),
            "Dietologist.InvitationNotFound");
        Assert.Equal(reply, thread.LastReadClientReplyId);
    }

    private static MarkRecommendationReadCommandHandler CreateMarkReadHandler(
        IRecommendationWriteRepository recommendations,
        InMemoryUserRepository users,
        IRecommendationCommentReadModelRepository comments,
        InMemoryInvitationRepository? invitations = null) {
        invitations ??= new InMemoryInvitationRepository();
        return new MarkRecommendationReadCommandHandler(recommendations, users, comments, invitations, invitations);
    }

    [Fact]
    public async Task MarkRecommendationRead_WithNullUserId_ReturnsFailure() {
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(
            new InMemoryRecommendationRepository(), new InMemoryUserRepository(), Substitute.For<IRecommendationCommentReadModelRepository>());

        Result result = await handler.Handle(
            new MarkRecommendationReadCommand(UserId: null, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task MarkRecommendationRead_WhenNotFound_ReturnsFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(userId));
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(new InMemoryRecommendationRepository(), userRepo, Substitute.For<IRecommendationCommentReadModelRepository>());

        Result result = await handler.Handle(
            new MarkRecommendationReadCommand(userId.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task MarkRecommendationRead_WithEmptyRecommendationId_ReturnsValidationFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(userId));
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(new InMemoryRecommendationRepository(), userRepo, Substitute.For<IRecommendationCommentReadModelRepository>());

        Result result = await handler.Handle(
            new MarkRecommendationReadCommand(userId.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("RecommendationId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task MarkRecommendationRead_WhenNotOwned_ReturnsFailure() {
        var clientId = UserId.New();
        var otherId = UserId.New();
        var recommendation = Recommendation.Create(UserId.New(), clientId, "text");
        var recRepo = new InMemoryRecommendationRepository();
        recRepo.Seed(recommendation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(otherId));
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(recRepo, userRepo, Substitute.For<IRecommendationCommentReadModelRepository>());

        Result result = await handler.Handle(
            new MarkRecommendationReadCommand(otherId.Value, recommendation.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task MarkRecommendationRead_WithValidOwner_Succeeds() {
        var clientId = UserId.New();
        var recommendation = Recommendation.Create(UserId.New(), clientId, "text");
        var recRepo = new InMemoryRecommendationRepository();
        recRepo.Seed(recommendation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(clientId));
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(recRepo, userRepo, Substitute.For<IRecommendationCommentReadModelRepository>());

        Result result = await handler.Handle(
            new MarkRecommendationReadCommand(clientId.Value, recommendation.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(recommendation.IsRead);
    }

    [Fact]
    public async Task MarkRecommendationRead_AcknowledgesOnlyTheVisibleReplyAndPreservesTheOriginalReadTime() {
        var clientId = UserId.New();
        var recommendation = Recommendation.Create(UserId.New(), clientId, "Advice");
        var recommendations = new InMemoryRecommendationRepository();
        recommendations.Seed(recommendation);
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(clientId));
        IRecommendationCommentReadModelRepository comments = Substitute.For<IRecommendationCommentReadModelRepository>();
        var visible = RecommendationCommentId.New();
        var reply = RecommendationCommentId.New();
        comments.GetVisibleReplyAsync(recommendation.Id, recommendation.DietologistUserId, visible, Arg.Any<CancellationToken>())
            .Returns(reply);
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(recommendations, users, comments);
        var mark = new MarkRecommendationReadCommand(clientId.Value, recommendation.Id.Value);

        ResultAssert.Success(await handler.Handle(mark, CancellationToken.None));
        DateTime? original = recommendation.ReadAtUtc;
        Assert.NotNull(original);
        Assert.Null(recommendation.LastReadReplyId);
        ResultAssert.Success(await handler.Handle(mark with { LastCommentId = visible.Value }, CancellationToken.None));
        ResultAssert.Success(await handler.Handle(mark with { LastCommentId = Guid.NewGuid() }, CancellationToken.None));

        Assert.Equal(reply, recommendation.LastReadReplyId);
        Assert.Equal(original, recommendation.ReadAtUtc);
    }

    [Fact]
    public async Task MarkRecommendationRead_WhenUserDeleted_ReturnsFailure() {
        var clientId = UserId.New();
        var recommendation = Recommendation.Create(UserId.New(), clientId, "text");
        var recRepo = new InMemoryRecommendationRepository();
        recRepo.Seed(recommendation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(clientId));
        MarkRecommendationReadCommandHandler handler = CreateMarkReadHandler(recRepo, userRepo, Substitute.For<IRecommendationCommentReadModelRepository>());

        Result result = await handler.Handle(
            new MarkRecommendationReadCommand(clientId.Value, recommendation.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
        Assert.False(recommendation.IsRead);
    }

    [Fact]
    public async Task RecommendationCreatedEventHandler_CreatesNotificationAndPushes() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var recId = RecommendationId.New();

        User dietologist = CreateUser(dietologistId, "diet@example.com");
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(dietologist);

        var notifRepo = new InMemoryNotificationRepository();
        var pusher = new FakeNotificationPusher();

        var handler = new RecommendationCreatedEventHandler(
            new NotificationClientRefreshService(notifRepo, pusher, CreateRefreshContext()),
            new InMemoryNotificationWriter(notifRepo, new FakeWebPushNotificationSender()),
            new RecommendationAuthorLabels(userRepo),
            new ImmediatePostCommitActionQueue());
        var domainEvent = new RecommendationCreatedDomainEvent(recId, dietologistId, clientId);

        await handler.Handle(new NotificationEnvelope<RecommendationCreatedDomainEvent>(domainEvent), CancellationToken.None);

        Assert.Single(notifRepo.Added);
        NewRecommendationNotificationPayload? payload = NotificationPayloadSerializer.Deserialize<NewRecommendationNotificationPayload>(notifRepo.Added[0].PayloadJson);
        Assert.Equal("diet@example.com", payload?.DietologistName);
        Assert.True(pusher.PushCalled);
    }

    [Fact]
    public async Task RecommendationCreatedEventHandler_WhenDietologistNotFound_UsesEmptyName() {
        var recId = RecommendationId.New();
        var clientId = UserId.New();
        var dietologistId = UserId.New();

        var notifRepo = new InMemoryNotificationRepository();
        var pusher = new FakeNotificationPusher();

        var handler = new RecommendationCreatedEventHandler(
            new NotificationClientRefreshService(notifRepo, pusher, CreateRefreshContext()),
            new InMemoryNotificationWriter(notifRepo, new FakeWebPushNotificationSender()),
            new RecommendationAuthorLabels(new InMemoryUserRepository()),
            new ImmediatePostCommitActionQueue());
        var domainEvent = new RecommendationCreatedDomainEvent(recId, dietologistId, clientId);

        await handler.Handle(new NotificationEnvelope<RecommendationCreatedDomainEvent>(domainEvent), CancellationToken.None);

        Assert.Single(notifRepo.Added);
        NewRecommendationNotificationPayload? payload = NotificationPayloadSerializer.Deserialize<NewRecommendationNotificationPayload>(notifRepo.Added[0].PayloadJson);
        Assert.Equal(string.Empty, payload?.DietologistName);
    }

    [Fact]
    public void NotificationTargetUrlResolver_ForRecommendation_ReturnsRecommendationsPage() {
        string recommendationId = Guid.NewGuid().ToString();

        string? targetUrl = NotificationTargetUrlResolver.Resolve(NotificationTypes.NewRecommendation, recommendationId);

        Assert.Equal($"/recommendations?recommendationId={recommendationId}", targetUrl);
    }

}
