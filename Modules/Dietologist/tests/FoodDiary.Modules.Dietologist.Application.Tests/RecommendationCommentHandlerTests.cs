using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendationComment;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationComments;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class RecommendationCommentHandlerTests {
    [Fact]
    public async Task CreateRecommendationComment_WhenCurrentUserAccessFails_ReturnsFailure() {
        IUserContextService users = Substitute.For<IUserContextService>();
        users.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(AuthenticationErrors.InvalidToken);
        var handler = new CreateRecommendationCommentCommandHandler(
            Substitute.For<IRecommendationReadRepository>(),
            Substitute.For<IRecommendationCommentWriteRepository>(),
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<INotificationWriter>(),
            Substitute.For<IAuditEntryWriter>(),
            users,
            Substitute.For<IUserDietologistProfileReadService>());

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(Guid.NewGuid(), Guid.NewGuid(), "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result, AuthenticationErrors.InvalidToken.Code);
    }

    [Fact]
    public async Task CreateRecommendationComment_WhenRecommendationIdIsEmpty_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var handler = new CreateRecommendationCommentCommandHandler(
            Substitute.For<IRecommendationReadRepository>(),
            Substitute.For<IRecommendationCommentWriteRepository>(),
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<INotificationWriter>(),
            Substitute.For<IAuditEntryWriter>(),
            CreateAccessibleUserContext(user),
            CreateProfileReadService(user));

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(user.Id.Value, Guid.Empty, "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateRecommendationComment_WhenAuthorLookupFails_ReturnsFailure() {
        var clientId = UserId.New();
        var recommendation = Recommendation.Create(UserId.New(), clientId, "Recommendation", DietologistInvitationId.New());
        IUserContextService users = Substitute.For<IUserContextService>();
        users.EnsureCanAccessAsync(clientId, Arg.Any<CancellationToken>())
            .Returns((Error?)null);
        users.GetAccessibleUserAsync(clientId, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<User>(AuthenticationErrors.InvalidToken));
        IUserDietologistProfileReadService profiles = Substitute.For<IUserDietologistProfileReadService>();
        profiles.GetAccessibleProfileAsync(clientId, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<UserDietologistProfileModel>(AuthenticationErrors.InvalidToken));
        var handler = new CreateRecommendationCommentCommandHandler(
            CreateRecommendationRepository(recommendation),
            Substitute.For<IRecommendationCommentWriteRepository>(),
            ActiveInvitations(recommendation),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<INotificationWriter>(),
            Substitute.For<IAuditEntryWriter>(),
            users,
            profiles);

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(clientId.Value, recommendation.Id.Value, "Text"),
            CancellationToken.None);

        ResultAssert.Failure(result, AuthenticationErrors.InvalidToken.Code);
    }

    [Fact]
    public async Task CreateRecommendationComment_WhenClientOwnsRecommendation_AddsCommentAndNotification() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var recommendation = Recommendation.Create(dietologistId, clientId, "Recommendation", DietologistInvitationId.New());
        var client = User.Create("client@example.com", "hash");
        typeof(User).GetProperty(nameof(User.Id))!.SetValue(client, clientId);
        IRecommendationCommentWriteRepository comments = Substitute.For<IRecommendationCommentWriteRepository>();
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IUserContextService users = CreateAccessibleUserContext(client);
        var handler = new CreateRecommendationCommentCommandHandler(
            CreateRecommendationRepository(recommendation),
            comments,
            ActiveInvitations(recommendation),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            notifications,
            Substitute.For<IAuditEntryWriter>(),
            users,
            CreateProfileReadService(client));

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(clientId.Value, recommendation.Id.Value, "  My question  "),
            CancellationToken.None);

        ResultAssert.Success(result);
        RecommendationCommentModel model = Assert.IsType<
            RecommendationCommentModel>(result.Value);
        Assert.Multiple(
            () => Assert.Equal("My question", model.Text),
            () => Assert.Equal(clientId.Value, model.AuthorUserId),
            () => Assert.Equal("client@example.com", model.AuthorEmail));
        await comments.Received(1).AddAsync(
            Arg.Is<RecommendationComment>(comment =>
                comment != null &&
                comment.RecommendationId == recommendation.Id &&
                comment.AuthorUserId == clientId &&
                comment.Text == "My question"),
            Arg.Any<CancellationToken>());
        await notifications.Received(1).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification != null && notification.UserId == dietologistId),
            sendWebPush: false,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task CreateRecommendationComment_WhenDietologistRelationshipIsInactive_ReturnsAccessDenied() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var recommendation = Recommendation.Create(dietologistId, clientId, "Recommendation");
        var dietologist = User.Create("dietologist@example.com", "hash");
        typeof(User).GetProperty(nameof(User.Id))!.SetValue(dietologist, dietologistId);
        IRecommendationCommentWriteRepository comments = Substitute.For<IRecommendationCommentWriteRepository>();
        var handler = new CreateRecommendationCommentCommandHandler(
            CreateRecommendationRepository(recommendation),
            comments,
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<INotificationWriter>(),
            Substitute.For<IAuditEntryWriter>(),
            CreateAccessibleUserContext(dietologist),
            CreateProfileReadService(dietologist));

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(dietologistId.Value, recommendation.Id.Value, "Reply"),
            CancellationToken.None);

        ResultAssert.Failure(result, "Dietologist.AccessDenied");
        await comments.DidNotReceive().AddAsync(
            Arg.Any<RecommendationComment>(),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task CreateRecommendationComment_WhenUserIsNotParticipant_DoesNotRevealRecommendation() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var outsider = User.Create("outsider@example.com", "hash");
        var recommendation = Recommendation.Create(dietologistId, clientId, "Recommendation");
        var handler = new CreateRecommendationCommentCommandHandler(
            CreateRecommendationRepository(recommendation),
            Substitute.For<IRecommendationCommentWriteRepository>(),
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<INotificationWriter>(),
            Substitute.For<IAuditEntryWriter>(),
            CreateAccessibleUserContext(outsider),
            CreateProfileReadService(outsider));

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(outsider.Id.Value, recommendation.Id.Value, "Reply"),
            CancellationToken.None);

        ResultAssert.Failure(result, "Dietologist.InvitationNotFound");
    }

    [Fact]
    public async Task GetRecommendationComments_WhenParticipant_ReturnsRepositoryOrder() {
        var clientId = UserId.New();
        var recommendation = Recommendation.Create(UserId.New(), clientId, "Recommendation");
        var expected = new List<RecommendationCommentReadModel> {
            new(Guid.NewGuid(), recommendation.Id.Value, clientId.Value, "Client", AuthorLastName: null, "client@example.com", "First", DateTime.UtcNow.AddMinutes(-1)),
            new(Guid.NewGuid(), recommendation.Id.Value, recommendation.DietologistUserId.Value, "Dietologist", AuthorLastName: null, "dietologist@example.com", "Second", DateTime.UtcNow),
        };
        IRecommendationCommentReadModelRepository comments = Substitute.For<IRecommendationCommentReadModelRepository>();
        comments.GetParticipantsAsync(recommendation.Id, Arg.Any<CancellationToken>())
            .Returns(new RecommendationParticipantsReadModel(recommendation.ClientUserId, recommendation.DietologistUserId));
        comments.GetPageByRecommendationAsync(recommendation.Id, Arg.Any<int>(), Arg.Any<int>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<(IReadOnlyList<RecommendationCommentReadModel> Items, int Total)>((expected, expected.Count)));
        var handler = new GetRecommendationCommentsQueryHandler(
            comments,
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            CreateCurrentUserAccess(), new CommentReadSnapshot());

        Result<PagedResponse<RecommendationCommentModel>> result =
            await handler.Handle(
                new GetRecommendationCommentsQuery(clientId.Value, recommendation.Id.Value),
                CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(
            result.Value.Data,
            first => Assert.Equal("First", first.Text),
            second => Assert.Equal("Second", second.Text));
    }

    [Fact]
    public async Task GetRecommendationComments_WhenUserIsNotParticipant_ReturnsFailure() {
        var recommendation = Recommendation.Create(UserId.New(), UserId.New(), "Recommendation");
        IRecommendationCommentReadModelRepository comments = Substitute.For<IRecommendationCommentReadModelRepository>();
        comments.GetParticipantsAsync(recommendation.Id, Arg.Any<CancellationToken>())
            .Returns(new RecommendationParticipantsReadModel(recommendation.ClientUserId, recommendation.DietologistUserId));
        var handler = new GetRecommendationCommentsQueryHandler(
            comments,
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            CreateCurrentUserAccess(), new CommentReadSnapshot());

        Result<PagedResponse<RecommendationCommentModel>> result =
            await handler.Handle(
                new GetRecommendationCommentsQuery(Guid.NewGuid(), recommendation.Id.Value),
                CancellationToken.None);

        ResultAssert.Failure(result, "Dietologist.InvitationNotFound");
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, false)]
    [InlineData(true, true)]
    [InlineData(false, true)]
    public async Task CreateRecommendationComment_OriginalInvitationIsCheckedForBothAuthorsUnderLock(bool asClient, bool reconnected) {
        var client = User.Create("client@example.com", "hash");
        var provider = User.Create("provider@example.com", "hash");
        User author = asClient ? client : provider;
        var advice = Recommendation.Create(provider.Id, client.Id, "Advice", DietologistInvitationId.New());
        IDietologistInvitationCreationRepository locks = Substitute.For<IDietologistInvitationCreationRepository>();
        IRecommendationCommentWriteRepository comments = Substitute.For<IRecommendationCommentWriteRepository>();
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IDietologistInvitationReadModelRepository invitations = reconnected
            ? ActiveInvitations(advice, DietologistInvitationId.New())
            : Substitute.For<IDietologistInvitationReadModelRepository>();
        var handler = new CreateRecommendationCommentCommandHandler(CreateRecommendationRepository(advice), comments, invitations,
            locks, notifications, Substitute.For<IAuditEntryWriter>(), CreateAccessibleUserContext(author), CreateProfileReadService(author));

        Result<RecommendationCommentModel> result = await handler.Handle(
            new CreateRecommendationCommentCommand(author.Id.Value, advice.Id.Value, "Reply"), CancellationToken.None);

        ResultAssert.Failure(result, "Dietologist.AccessDenied");
        Received.InOrder(() => {
            _ = locks.LockClientAsync(client.Id, Arg.Any<CancellationToken>());
            _ = invitations.GetActiveRecipientsAsync(provider.Id, Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>());
        });
        await comments.DidNotReceiveWithAnyArgs().AddAsync(default!, default);
        Assert.Empty(notifications.ReceivedCalls());
    }

    private static IDietologistInvitationReadModelRepository ActiveInvitations(
        Recommendation recommendation, DietologistInvitationId? replacement = null) {
        IDietologistInvitationReadModelRepository invitations = Substitute.For<IDietologistInvitationReadModelRepository>();
        invitations.GetActiveRecipientsAsync(recommendation.DietologistUserId, Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<UserId, RecommendationRecipientReadModel> {
                [recommendation.ClientUserId] = new(replacement ?? recommendation.InvitationId!.Value,
                    new DietologistPermissionsReadModel(ShareMeals: true, ShareStatistics: true, ShareWeight: true,
                        ShareWaist: true, ShareGoals: true, ShareHydration: true, ShareProfile: true, ShareFasting: true)),
            });
        return invitations;
    }

    private static IRecommendationReadRepository CreateRecommendationRepository(Recommendation recommendation) {
        IRecommendationReadRepository repository = Substitute.For<IRecommendationReadRepository>();
        repository.GetByIdAsync(recommendation.Id, Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(recommendation);
        return repository;
    }

    private static IUserContextService CreateAccessibleUserContext(User user) {
        IUserContextService service = Substitute.For<IUserContextService>();
        service.EnsureCanAccessAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns((Error?)null);
        service.GetAccessibleUserAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success(user));
        return service;
    }

    private static IUserDietologistProfileReadService CreateProfileReadService(User user) {
        IUserDietologistProfileReadService service = Substitute.For<IUserDietologistProfileReadService>();
        service.GetAccessibleProfileAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserDietologistProfileModel(
                user.Id.Value,
                user.Email,
                user.FirstName,
                user.LastName,
                user.Language,
                IsDietologist: false)));
        return service;
    }

    private static ICurrentUserAccessService CreateCurrentUserAccess() {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns((Error?)null);
        return service;
    }
}
