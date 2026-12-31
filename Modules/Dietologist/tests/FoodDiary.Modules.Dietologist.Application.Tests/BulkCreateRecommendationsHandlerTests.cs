using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Application.EventHandlers;
using FoodDiary.Modules.Dietologist.Domain.Events;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Application.Commands.BulkCreateRecommendations;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class BulkCreateRecommendationsHandlerTests {
    [Fact]
    public async Task Handle_ReconnectedAfterReview_OnlyDeliversToUnchangedRelationship() {
        var author = User.Create("dietologist@example.com", "hash");
        var first = UserId.New();
        var second = UserId.New();
        RecommendationRecipientReadModel unchanged = Permissions(allowed: true);
        IDietologistInvitationReadModelRepository invitations = Substitute.For<IDietologistInvitationReadModelRepository>();
        invitations.GetActiveRecipientsAsync(author.Id, Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<UserId, RecommendationRecipientReadModel> {
                [second] = unchanged,
                [first] = Permissions(allowed: true),
            });
        IRecommendationBulkDispatchRepository dispatches = Substitute.For<IRecommendationBulkDispatchRepository>();
        dispatches.GetExistingAsync(author.Id, "send", Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns([]);
        IRecommendationWriteRepository recommendations = Substitute.For<IRecommendationWriteRepository>();
        var handler = new BulkCreateRecommendationsCommandHandler(
            recommendations, dispatches, dispatches, invitations, Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(author), new RecommendationAuthorLabels(Substitute.For<IUserDietologistProfileReadService>()));
        var request = new BulkCreateRecommendationsCommand(
            author.Id.Value, [first.Value, second.Value], "Message", "send", [Guid.NewGuid(), unchanged.InvitationId.Value]);
        var validator = new BulkCreateRecommendationsCommandValidator();
        Assert.True((await validator.ValidateAsync(request, CancellationToken.None)).IsValid);
        Assert.False((await validator.ValidateAsync(request with { ExpectedInvitationIds = [Guid.NewGuid()] }, CancellationToken.None)).IsValid);
        Assert.False((await validator.ValidateAsync(request with { ExpectedInvitationIds = [Guid.Empty, Guid.NewGuid()] }, CancellationToken.None)).IsValid);
        Result<BulkRecommendationResultModel> result = await handler.Handle(request, CancellationToken.None);
        Assert.Collection(result.Value.Recipients, item => Assert.False(item.Succeeded), item => Assert.True(item.Succeeded));
        await recommendations.DidNotReceive().AddAsync(
            Arg.Is<Recommendation>(r => r.ClientUserId == first), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_WhenSomeRelationshipsAreInactive_ReturnsPartialSuccess() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var activeClientId = UserId.New();
        var inactiveClientId = UserId.New();
        IRecommendationWriteRepository recommendations = Substitute.For<IRecommendationWriteRepository>();
        IRecommendationBulkDispatchRepository dispatches = Substitute.For<IRecommendationBulkDispatchRepository>();
        dispatches.GetExistingAsync(
                dietologist.Id,
                "request-1",
                Arg.Any<IReadOnlyCollection<UserId>>(),
                Arg.Any<CancellationToken>())
            .Returns([]);
        IDietologistInvitationReadModelRepository invitations = CreateInvitationRepository(
            dietologist.Id,
            activeClientId);
        var handler = new BulkCreateRecommendationsCommandHandler(
            recommendations,
            dispatches,
            dispatches,
            invitations,
            Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(dietologist), new RecommendationAuthorLabels(Substitute.For<IUserDietologistProfileReadService>()));

        Result<BulkRecommendationResultModel> result = await handler.Handle(
            new BulkCreateRecommendationsCommand(
                dietologist.Id.Value,
                [activeClientId.Value, inactiveClientId.Value],
                "Recommendation",
                "request-1"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(
            result.Value.Recipients,
            recipient => Assert.Multiple(
                () => Assert.Equal(activeClientId.Value, recipient.ClientUserId),
                () => Assert.True(recipient.Succeeded),
                () => Assert.False(recipient.WasAlreadyProcessed)),
            recipient => Assert.Multiple(
                () => Assert.Equal(inactiveClientId.Value, recipient.ClientUserId),
                () => Assert.False(recipient.Succeeded),
                () => Assert.Equal("Dietologist.AccessDenied", recipient.ErrorCode)));
        await recommendations.Received(1).AddAsync(
            Arg.Is<Recommendation>(recommendation =>
                recommendation != null && recommendation.ClientUserId == activeClientId),
            Arg.Any<CancellationToken>());
        await dispatches.Received(1).AddAsync(
            Arg.Is<RecommendationBulkDispatch>(dispatch =>
                dispatch != null && dispatch.ClientUserId == activeClientId),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_WhenRecipientWasAlreadyProcessed_DoesNotCreateDuplicate() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        var existingRecommendationId = RecommendationId.New();
        IRecommendationWriteRepository recommendations = Substitute.For<IRecommendationWriteRepository>();
        IRecommendationBulkDispatchRepository dispatches = Substitute.For<IRecommendationBulkDispatchRepository>();
        dispatches.GetExistingAsync(
                dietologist.Id,
                "request-2",
                Arg.Any<IReadOnlyCollection<UserId>>(),
                Arg.Any<CancellationToken>())
            .Returns([
                new RecommendationBulkDispatchReadModel(
                    clientId.Value,
                    existingRecommendationId.Value),
            ]);
        var handler = new BulkCreateRecommendationsCommandHandler(
            recommendations,
            dispatches,
            dispatches,
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(dietologist), new RecommendationAuthorLabels(Substitute.For<IUserDietologistProfileReadService>()));

        Result<BulkRecommendationResultModel> result = await handler.Handle(
            new BulkCreateRecommendationsCommand(
                dietologist.Id.Value,
                [clientId.Value],
                "Recommendation",
                "request-2"),
            CancellationToken.None);

        ResultAssert.Success(result);
        BulkRecommendationRecipientResultModel recipient = Assert.Single(result.Value.Recipients);
        Assert.Multiple(
            () => Assert.True(recipient.Succeeded),
            () => Assert.True(recipient.WasAlreadyProcessed),
            () => Assert.Equal(existingRecommendationId.Value, recipient.RecommendationId));
        await recommendations.DidNotReceive().AddAsync(
            Arg.Any<Recommendation>(),
            Arg.Any<CancellationToken>());
        await dispatches.DidNotReceive().AddAsync(
            Arg.Any<RecommendationBulkDispatch>(),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_WhenActiveClientSharesNoCategories_DoesNotCreateRecommendation() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        IRecommendationWriteRepository recommendations = Substitute.For<IRecommendationWriteRepository>();
        IRecommendationBulkDispatchRepository dispatches = Substitute.For<IRecommendationBulkDispatchRepository>();
        dispatches.GetExistingAsync(
                dietologist.Id, "no-permission", Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns([]);
        IDietologistInvitationReadModelRepository invitations = CreateInvitationRepository(dietologist.Id, activeClientId: null, clientId);
        var handler = new BulkCreateRecommendationsCommandHandler(
            recommendations, dispatches, dispatches, invitations, Substitute.For<IDietologistInvitationCreationRepository>(), CreateUserContext(dietologist), new RecommendationAuthorLabels(Substitute.For<IUserDietologistProfileReadService>()));

        Result<BulkRecommendationResultModel> result = await handler.Handle(
            new BulkCreateRecommendationsCommand(dietologist.Id.Value, [clientId.Value], "Recommendation", "no-permission"),
            CancellationToken.None);

        ResultAssert.Success(result);
        BulkRecommendationRecipientResultModel recipient = Assert.Single(result.Value.Recipients);
        Assert.Multiple(
            () => Assert.False(recipient.Succeeded),
            () => Assert.Equal("Dietologist.PermissionDenied", recipient.ErrorCode),
            () => Assert.Null(recipient.RecommendationId),
            () => Assert.False(recipient.WasAlreadyProcessed));
        await recommendations.DidNotReceive().AddAsync(Arg.Any<Recommendation>(), Arg.Any<CancellationToken>());
        await dispatches.DidNotReceive().AddAsync(Arg.Any<RecommendationBulkDispatch>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Handle_WhenOneActiveClientSharesNoCategories_OnlyCreatesForPermittedClient() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var permittedClientId = UserId.New();
        var deniedClientId = UserId.New();
        IRecommendationWriteRepository recommendations = Substitute.For<IRecommendationWriteRepository>();
        IRecommendationBulkDispatchRepository dispatches = Substitute.For<IRecommendationBulkDispatchRepository>();
        dispatches.GetExistingAsync(
                dietologist.Id, "mixed-permissions", Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns([]);
        IDietologistInvitationReadModelRepository invitations = CreateInvitationRepository(dietologist.Id, permittedClientId, deniedClientId);
        var handler = new BulkCreateRecommendationsCommandHandler(
            recommendations, dispatches, dispatches, invitations, Substitute.For<IDietologistInvitationCreationRepository>(), CreateUserContext(dietologist), new RecommendationAuthorLabels(Substitute.For<IUserDietologistProfileReadService>()));

        Result<BulkRecommendationResultModel> result = await handler.Handle(
            new BulkCreateRecommendationsCommand(
                dietologist.Id.Value, [permittedClientId.Value, deniedClientId.Value], "Recommendation", "mixed-permissions"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(
            result.Value.Recipients,
            recipient => Assert.Multiple(
                () => Assert.Equal(permittedClientId.Value, recipient.ClientUserId),
                () => Assert.True(recipient.Succeeded)),
            recipient => Assert.Multiple(
                () => Assert.Equal(deniedClientId.Value, recipient.ClientUserId),
                () => Assert.False(recipient.Succeeded),
                () => Assert.Equal("Dietologist.PermissionDenied", recipient.ErrorCode)));
        await recommendations.Received(1).AddAsync(Arg.Any<Recommendation>(), Arg.Any<CancellationToken>());
        await recommendations.DidNotReceive().AddAsync(
            Arg.Is<Recommendation>(recommendation => recommendation.ClientUserId == deniedClientId), Arg.Any<CancellationToken>());
        await dispatches.Received(1).AddAsync(Arg.Any<RecommendationBulkDispatch>(), Arg.Any<CancellationToken>());
        await dispatches.DidNotReceive().AddAsync(
            Arg.Is<RecommendationBulkDispatch>(dispatch => dispatch.ClientUserId == deniedClientId), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(1)]
    [InlineData(17)]
    [InlineData(100)]
    public async Task Handle_BatchesPermissionsAndAuthorOncePerAttempt(int count) {
        var author = User.Create("dietologist@example.com", "hash");
        UserId[] clients = [.. Enumerable.Range(0, count).Select(_ => UserId.New())];
        IDietologistInvitationReadModelRepository invitations = Substitute.For<IDietologistInvitationReadModelRepository>();
        invitations.GetActiveRecipientsAsync(author.Id, Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(clients.ToDictionary(id => id, _ => Permissions(allowed: true)));
        IRecommendationBulkDispatchRepository dispatches = Substitute.For<IRecommendationBulkDispatchRepository>();
        dispatches.GetExistingAsync(author.Id, "key", Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns([]);
        IUserDietologistProfileReadService profiles = Substitute.For<IUserDietologistProfileReadService>();
        var labels = new RecommendationAuthorLabels(profiles);
        var handler = new BulkCreateRecommendationsCommandHandler(
            Substitute.For<IRecommendationWriteRepository>(), dispatches, dispatches, invitations, Substitute.For<IDietologistInvitationCreationRepository>(), CreateUserContext(author), labels);
        var events = new RecommendationCreatedEventHandler(
            Substitute.For<INotificationClientRefreshService>(), Substitute.For<INotificationWriter>(),
            labels, Substitute.For<IPostCommitActionQueue>());

        Result<BulkRecommendationResultModel> result = await handler.Handle(
            new BulkCreateRecommendationsCommand(author.Id.Value, [.. clients.Select(id => id.Value)], "Text", "key"),
            CancellationToken.None);

        ResultAssert.Success(result);
        foreach (BulkRecommendationRecipientResultModel item in result.Value.Recipients) {
            var created = new RecommendationCreatedDomainEvent(
                new RecommendationId(item.RecommendationId!.Value), author.Id, new UserId(item.ClientUserId));
            await events.Handle(new NotificationEnvelope<RecommendationCreatedDomainEvent>(created), CancellationToken.None);
        }

        await invitations.Received(1).GetActiveRecipientsAsync(author.Id,
            Arg.Is<IReadOnlyCollection<UserId>>(ids => ids.SequenceEqual(clients)), Arg.Any<CancellationToken>());
        await profiles.Received(1).FindByIdAsync(author.Id, Arg.Any<CancellationToken>());
        var unrelated = new RecommendationCreatedDomainEvent(RecommendationId.New(), author.Id, UserId.New());
        await events.Handle(new NotificationEnvelope<RecommendationCreatedDomainEvent>(unrelated), CancellationToken.None);
        await profiles.Received(2).FindByIdAsync(author.Id, Arg.Any<CancellationToken>());
    }

    private static RecommendationRecipientReadModel Permissions(bool allowed) =>
        new(DietologistInvitationId.New(), new DietologistPermissionsReadModel(ShareMeals: allowed, ShareStatistics: false, ShareWeight: false, ShareWaist: false,
            ShareGoals: false, ShareHydration: false, ShareProfile: false, ShareFasting: false));

    private static IDietologistInvitationReadModelRepository CreateInvitationRepository(
        UserId dietologistId, UserId? activeClientId, UserId? deniedClientId = null) {
        IDietologistInvitationReadModelRepository repository = Substitute.For<IDietologistInvitationReadModelRepository>();
        var permissions = new Dictionary<UserId, RecommendationRecipientReadModel>();
        if (activeClientId is { } allowed) {
            permissions.Add(allowed, Permissions(allowed: true));
        }
        if (deniedClientId is { } denied) {
            permissions.Add(denied, Permissions(allowed: false));
        }
        repository.GetActiveRecipientsAsync(dietologistId, Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(permissions);
        return repository;
    }

    private static IUserContextService CreateUserContext(User user) {
        IUserContextService service = Substitute.For<IUserContextService>();
        service.EnsureCanAccessAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns((Error?)null);
        service.GetAccessibleUserAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success(user));
        return service;
    }
}
