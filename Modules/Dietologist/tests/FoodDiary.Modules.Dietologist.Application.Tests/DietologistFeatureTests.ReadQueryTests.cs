using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientGoals;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationByToken;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClients;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologistRelationship;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyRecommendations;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationsForClient;
using FoodDiary.Modules.Dietologist.Application.Services;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Hydration.Contracts.Models;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

public partial class DietologistFeatureTests {

    [Fact]
    public async Task GetInvitationForCurrentUser_AfterAccepted_ReturnsAcceptedStatus() {
        var dietologistId = UserId.New();
        User user = CreateUser(dietologistId, "diet@example.com");
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(user);

        DietologistInvitation invitation = CreateAcceptedInvitation(UserId.New(), dietologistId);
        typeof(DietologistInvitation).GetProperty(nameof(DietologistInvitation.DietologistEmail))!
            .SetValue(invitation, "diet@example.com");

        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler(invRepo, userRepo);

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(dietologistId.Value, invitation.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Accepted", result.Value.Status);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WithNullUserId_ReturnsFailure() {
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler();

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(UserId: null, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WhenUserDeleted_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(dietologistId, "diet@example.com"));
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler(userContextService: userRepo);

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(dietologistId.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WhenInvitationMissingAfterUserAccess_ReturnsFailure() {
        var dietologistId = UserId.New();
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler(
            new InMemoryInvitationRepository(),
            new SequenceUserRepository(CreateUser(dietologistId, "diet@example.com"), null));

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(dietologistId.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.InvitationNotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WhenInvitationMissing_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler(userContextService: userRepo);

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(dietologistId.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.InvitationNotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WhenEmailDoesNotMatch_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "other@example.com"));

        DietologistInvitation invitation = CreatePendingInvitation(UserId.New(), "diet@example.com");
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler(invRepo, userRepo);

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(dietologistId.Value, invitation.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.AccessDenied", result.Error.Code);
    }

    [Fact]
    public async Task GetMyDietologist_WithNullUserId_ReturnsFailure() {
        GetMyDietologistQueryHandler handler = CreateGetMyDietologistHandler();

        Result<DietologistInfoModel?> result = await handler.Handle(
            new GetMyDietologistQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyDietologist_WhenNoDietologist_ReturnsNull() {
        var userId = UserId.New();
        User user = CreateUser(userId);
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(user);

        GetMyDietologistQueryHandler handler = CreateGetMyDietologistHandler(currentUserAccessService: userRepo);

        Result<DietologistInfoModel?> result = await handler.Handle(
            new GetMyDietologistQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task GetMyDietologist_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(userId));

        GetMyDietologistQueryHandler handler = CreateGetMyDietologistHandler(currentUserAccessService: userRepo);

        Result<DietologistInfoModel?> result = await handler.Handle(
            new GetMyDietologistQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetMyDietologist_WithAcceptedInvitation_ReturnsDietologistInfo() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        User client = CreateUser(clientId, "client@example.com");
        User dietologist = CreateUser(dietologistId, "diet@example.com");
        typeof(User).GetProperty(nameof(User.FirstName))!.SetValue(dietologist, "Dana");
        typeof(User).GetProperty(nameof(User.LastName))!.SetValue(dietologist, "Smith");

        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        SetInvitationProfile(invitation, client: client);
        SetInvitationProfile(invitation, dietologist: dietologist);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(client);
        GetMyDietologistQueryHandler handler = CreateGetMyDietologistHandler(invRepo, userRepo);

        Result<DietologistInfoModel?> result = await handler.Handle(
            new GetMyDietologistQuery(clientId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(result.Value);
        Assert.Equal(dietologistId.Value, result.Value.DietologistUserId);
        Assert.Equal("diet@example.com", result.Value.Email);
        Assert.Equal("Dana", result.Value.FirstName);
        Assert.Equal("Smith", result.Value.LastName);
    }

    [Fact]
    public async Task GetMyClients_WithNullUserId_ReturnsFailure() {
        GetMyClientsQueryHandler handler = CreateGetMyClientsHandler();

        Result<IReadOnlyList<ClientSummaryModel>> result = await handler.Handle(
            new GetMyClientsQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyClients_WhenNoClients_ReturnsEmptyList() {
        var userId = UserId.New();
        User user = CreateUser(userId);
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(user);

        GetMyClientsQueryHandler handler = CreateGetMyClientsHandler(currentUserAccessService: userRepo);

        Result<IReadOnlyList<ClientSummaryModel>> result = await handler.Handle(
            new GetMyClientsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value);
    }

    [Fact]
    public async Task GetMyClients_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(userId));

        GetMyClientsQueryHandler handler = CreateGetMyClientsHandler(currentUserAccessService: userRepo);

        Result<IReadOnlyList<ClientSummaryModel>> result = await handler.Handle(
            new GetMyClientsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetMyClients_WhenProfileSharingDisabled_HidesProfileFields() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        User dietologist = CreateUser(dietologistId, "diet@example.com");
        User client = CreateUser(clientId, "client@example.com");
        typeof(User).GetProperty(nameof(User.FirstName))!.SetValue(client, "Alice");
        typeof(User).GetProperty(nameof(User.LastName))!.SetValue(client, "Walker");
        typeof(User).GetProperty(nameof(User.ProfileImage))!.SetValue(client, "https://cdn.example.com/avatar.jpg");
        typeof(User).GetProperty(nameof(User.Gender))!.SetValue(client, "F");
        typeof(User).GetProperty(nameof(User.HeightCm))!.SetValue(client, 170d);
        typeof(User).GetProperty(nameof(User.ActivityLevel))!.SetValue(client, ActivityLevel.High);
        typeof(User).GetProperty(nameof(User.BirthDate))!.SetValue(client, new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc));

        DietologistInvitation invitation = CreateAcceptedInvitation(
            clientId,
            dietologistId,
            new DietologistPermissions(
                ShareMeals: true,
                ShareStatistics: true,
                ShareWeight: true,
                ShareWaist: true,
                ShareGoals: true,
                ShareHydration: true,
                ShareProfile: false,
                ShareFasting: true));

        SetInvitationProfile(invitation, client: client);
        SetInvitationProfile(invitation, dietologist: dietologist);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(dietologist);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        GetMyClientsQueryHandler handler = CreateGetMyClientsHandler(invRepo, userRepo);

        Result<IReadOnlyList<ClientSummaryModel>> result = await handler.Handle(new GetMyClientsQuery(dietologistId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        ClientSummaryModel clientSummary = Assert.Single(result.Value);
        Assert.Equal("client@example.com", clientSummary.Email);
        Assert.Null(clientSummary.FirstName);
        Assert.Null(clientSummary.LastName);
        Assert.Null(clientSummary.ProfileImage);
        Assert.Null(clientSummary.BirthDate);
        Assert.Null(clientSummary.Gender);
        Assert.Null(clientSummary.HeightCm);
        Assert.Null(clientSummary.ActivityLevel);
        Assert.False(clientSummary.Permissions.ShareProfile);
    }

    [Fact]
    public async Task GetInvitationByToken_WhenNotFound_ReturnsFailure() {
        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler();

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetInvitationByToken_WithEmptyUserId_ReturnsFailure() {
        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler();

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(Guid.Empty, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetInvitationByToken_WithEmptyInvitationId_ReturnsFailure() {
        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler();

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(Guid.NewGuid(), Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetInvitationByToken_WhenExpired_ReturnsFailure() {
        var clientId = UserId.New();
        var invitation = DietologistInvitation.Create(
            clientId, "diet@example.com", "hash",
            DateTime.UtcNow.AddDays(-1), AllDomainPermissions);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);
        var userRepo = new InMemoryUserRepository();
        var dietologistId = UserId.New();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));

        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler(invRepo, userRepo);

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(dietologistId.Value, invitation.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task InvitationReadService_AtExactExpiry_UsesExpiredBoundaryConsistently() {
        var utcNow = new DateTime(2026, 8, 19, 12, 0, 0, DateTimeKind.Utc);
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var invitation = DietologistInvitation.Create(
            clientId,
            "diet@example.com",
            "hash",
            utcNow,
            AllDomainPermissions);
        var invitationRepository = new InMemoryInvitationRepository();
        invitationRepository.Seed(invitation);
        var userRepository = new InMemoryUserRepository();
        userRepository.Seed(CreateUser(dietologistId, "diet@example.com"));
        var service = new GetInvitationByTokenQueryHandler(invitationRepository, userRepository, new FixedTimeProvider(utcNow), userRepository);

        Result<InvitationModel> tokenResult = await service.Handle(new GetInvitationByTokenQuery(dietologistId.Value, invitation.Id.Value), CancellationToken.None);
        DietologistInvitationForCurrentUserModel currentUserModel = ResultAssert.Success(
            await new GetInvitationForCurrentUserQueryHandler(invitationRepository, userRepository, new FixedTimeProvider(utcNow), userRepository).Handle(new GetInvitationForCurrentUserQuery(dietologistId.Value, invitation.Id.Value), CancellationToken.None));

        Assert.Multiple(
            () => ResultAssert.Failure(tokenResult, "Dietologist.InvitationExpired"),
            () => Assert.Equal("Expired", currentUserModel.Status));
    }

    [Fact]
    public async Task GetInvitationByToken_WhenNotPending_ReturnsFailure() {
        var clientId = UserId.New();
        DietologistInvitation invitation = CreatePendingInvitation(clientId);
        invitation.Decline();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);
        var userRepo = new InMemoryUserRepository();
        var dietologistId = UserId.New();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));

        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler(invRepo, userRepo);

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(dietologistId.Value, invitation.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetInvitationByToken_WhenCurrentUserEmailDoesNotMatchInvitation_ReturnsFailure() {
        var clientId = UserId.New();
        DietologistInvitation invitation = CreatePendingInvitation(clientId, "diet@example.com");
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "other@example.com"));
        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler(invRepo, userRepo);

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(dietologistId.Value, invitation.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.InvitationNotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetInvitationByToken_WithPendingInvitation_ReturnsModel() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));

        DietologistInvitation invitation = CreatePendingInvitation(UserId.New(), "diet@example.com");
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        GetInvitationByTokenQueryHandler handler = CreateGetInvitationByTokenHandler(invRepo, userRepo);

        Result<InvitationModel> result = await handler.Handle(
            new GetInvitationByTokenQuery(dietologistId.Value, invitation.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(invitation.Id.Value, result.Value.InvitationId);
        Assert.Equal("client@example.com", result.Value.ClientEmail);
        Assert.Equal(DietologistInvitationStatus.Pending.ToString(), result.Value.Status);
    }

    [Fact]
    public async Task GetClientDashboard_WithNullUserId_ReturnsFailure() {
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler();

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(UserId: null, Guid.NewGuid(), DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientDashboard_WhenNoAccess_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(userRepository: userRepo);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, Guid.NewGuid(), DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientDashboard_WhenDietologistAccessFails_ReturnsFailure() {
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler();
        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(UserId.New().Value, Guid.NewGuid(), DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientDashboard_WithEmptyClientId_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(userRepository: userRepo);
        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, Guid.Empty, DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientDashboard_WhenMealsAllowedAndStatisticsDenied_ReturnsMaskedDashboard() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var noStatsPermissions = new DietologistPermissions(
            ShareMeals: true,
            ShareStatistics: false,
            ShareWeight: false,
            ShareWaist: false,
            ShareGoals: false,
            ShareHydration: false,
            ShareProfile: false,
            ShareFasting: false);
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId, noStatsPermissions);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        DashboardSnapshotModel snapshot = CreateDashboardSnapshot() with {
            Hydration = new HydrationDailyModel(DateTime.UtcNow, 250, 2500),
            HydrationHistory = new DashboardHydrationHistoryModel([], HasMore: true),
            CaloriesBurned = 300,
            CycleHidden = true,
        };
        var snapshotBuilder = new RecordingDashboardSnapshotBuilder(snapshot);
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(invRepo, snapshotBuilder, userRepo);
        DateTime dateFrom = DateTime.UtcNow.Date;
        DateTime dateTo = dateFrom.AddDays(6);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, clientId.Value, dateFrom, dateTo, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.Meals.Total);
        Assert.Equal(0, result.Value.Statistics.TotalCalories);
        Assert.Null(result.Value.Weight.Latest);
        Assert.Null(result.Value.Hydration);
        Assert.Null(result.Value.HydrationHistory);
        Assert.Equal(0, result.Value.CaloriesBurned);
        Assert.False(result.Value.CycleHidden);
        DashboardSnapshotRequest request = Assert.IsType<DashboardSnapshotRequest>(snapshotBuilder.LastRequest);
        Assert.Equal(new DashboardSnapshotSections(
            IncludeStatistics: false, IncludeMeals: true, IncludeWeight: false, IncludeWaist: false,
            IncludeHydration: false, IncludeFasting: false, IncludeAdvice: false, IncludeLayout: false,
            IncludeExercise: false, IncludeTdee: false, IncludeCycle: false), request.Sections);
        Assert.Equal(dateTo, request.DateTo?.Date);
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(true, true)]
    [InlineData(false, false)]
    [InlineData(false, true)]
    public async Task GetClientDashboard_GoalPermissionMasksEveryTargetWithoutHidingSharedMeasurements(bool statistics, bool goals) {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var permissions = new DietologistPermissions(ShareMeals: true, ShareStatistics: statistics, ShareWeight: true,
            ShareWaist: true, ShareGoals: goals, ShareHydration: true, ShareProfile: false, ShareFasting: false);
        var invitations = new InMemoryInvitationRepository();
        invitations.Seed(CreateAcceptedInvitation(clientId, dietologistId, permissions));
        DashboardSnapshotModel snapshot = CreateDashboardSnapshot();
        snapshot = snapshot with {
            Statistics = snapshot.Statistics with { ProteinGoal = 140, FatGoal = 70, CarbGoal = 240, FiberGoal = 30 },
            WeeklyCalories = [new DailyCaloriesModel(snapshot.Date, 1200, Proteins: 100, Fats: 55, Carbs: 80, Fiber: 10,
                CalorieGoal: 1800, ProteinGoal: 125, FatGoal: 65, CarbGoal: 205, FiberGoal: 26)],
            Hydration = new HydrationDailyModel(snapshot.Date, TotalMl: 250, GoalMl: 2500),
        };
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(
            invitations, new RecordingDashboardSnapshotBuilder(snapshot), users);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, clientId.Value, snapshot.Date, DateTo: null,
                Page: 1, PageSize: 10, Locale: "en", TrendDays: 7),
            CancellationToken.None);

        DashboardSnapshotModel dashboard = ResultAssert.Success(result);
        Assert.NotNull(dashboard.Hydration);
        Assert.Multiple(
            () => Assert.Equal(statistics && goals ? 2000 : 0, dashboard.DailyGoal),
            () => Assert.Equal(statistics && goals ? 14000 : 0, dashboard.WeeklyCalorieGoal),
            () => Assert.Equal(statistics ? 1200 : 0, dashboard.Statistics.TotalCalories),
            () => Assert.Equal(statistics && goals ? 140 : (double?)null, dashboard.Statistics.ProteinGoal),
            () => Assert.Equal(statistics && goals ? 70 : (double?)null, dashboard.Statistics.FatGoal),
            () => Assert.Equal(statistics && goals ? 240 : (double?)null, dashboard.Statistics.CarbGoal),
            () => Assert.Equal(statistics && goals ? 30 : (double?)null, dashboard.Statistics.FiberGoal),
            () => Assert.Equal(snapshot.Weight.Latest, dashboard.Weight.Latest),
            () => Assert.Equal(snapshot.Waist.Latest, dashboard.Waist.Latest),
            () => Assert.Equal(goals ? 70 : (double?)null, dashboard.Weight.DesiredWeightKg),
            () => Assert.Equal(goals ? 80 : (double?)null, dashboard.Waist.DesiredWaistCm),
            () => Assert.Equal(250, dashboard.Hydration.TotalMl),
            () => Assert.Equal(goals ? 2500 : (double?)null, dashboard.Hydration.GoalMl),
            () => Assert.Equal(snapshot.Meals, dashboard.Meals));
        if (statistics) {
            DailyCaloriesModel point = Assert.Single(dashboard.WeeklyCalories);
            Assert.Equal(goals ? snapshot.WeeklyCalories[0]
                : new DailyCaloriesModel(snapshot.Date, 1200, Proteins: 100, Fats: 55, Carbs: 80, Fiber: 10), point);
        } else {
            Assert.Empty(dashboard.WeeklyCalories);
        }
    }

    [Fact]
    public async Task GetClientDashboard_WhenAuthorized_PersistsRequiredSensitiveReadAudit() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invitationRepository = new InMemoryInvitationRepository();
        invitationRepository.Seed(CreateAcceptedInvitation(clientId, dietologistId));
        var userRepository = new InMemoryUserRepository();
        userRepository.Seed(CreateUser(dietologistId, "diet@example.com"));
        IAuditEntryWriter auditWriter = Substitute.For<IAuditEntryWriter>();
        IUnitOfWork unitOfWork = Substitute.For<IUnitOfWork>();
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(
            invitationRepository,
            new RecordingDashboardSnapshotBuilder(CreateDashboardSnapshot()),
            userRepository,
            auditWriter,
            unitOfWork);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(
                dietologistId.Value,
                clientId.Value,
                DateTime.UtcNow,
                DateTo: null,
                1,
                10,
                "en",
                7),
            CancellationToken.None);

        ResultAssert.Success(result);
        await auditWriter.Received(1).AddAsync(
            dietologistId,
            clientId.Value,
            "dietologist.dashboard.accessed",
            "ClientDashboard",
            clientId.Value.ToString(),
            metadata: null,
            Arg.Any<CancellationToken>());
        await unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetClientDashboard_WhenRequiredAuditCommitFails_DoesNotReturnSensitiveDashboard() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invitationRepository = new InMemoryInvitationRepository();
        invitationRepository.Seed(CreateAcceptedInvitation(clientId, dietologistId));
        var userRepository = new InMemoryUserRepository();
        userRepository.Seed(CreateUser(dietologistId, "diet@example.com"));
        IUnitOfWork unitOfWork = Substitute.For<IUnitOfWork>();
        unitOfWork.SaveChangesAsync(Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("audit persistence failed")));
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(
            invitationRepository,
            new RecordingDashboardSnapshotBuilder(CreateDashboardSnapshot()),
            userRepository,
            Substitute.For<IAuditEntryWriter>(),
            unitOfWork);

        await Assert.ThrowsAsync<InvalidOperationException>(() => handler.Handle(
            new GetDietologistClientDashboardQuery(
                dietologistId.Value,
                clientId.Value,
                DateTime.UtcNow,
                DateTo: null,
                1,
                10,
                "en",
                7),
            CancellationToken.None));
    }

    [Fact]
    public async Task GetClientDashboard_WhenNoDashboardPermissions_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var noDashboardPermissions = new DietologistPermissions(
            ShareMeals: false,
            ShareStatistics: false,
            ShareWeight: false,
            ShareWaist: false,
            ShareGoals: true,
            ShareHydration: false,
            ShareProfile: true,
            ShareFasting: false);
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId, noDashboardPermissions);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(invRepo, userRepository: userRepo);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, clientId.Value, DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientDashboard_WhenDietologistDeleted_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(CreateAcceptedInvitation(clientId, dietologistId));

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(dietologistId, "diet@example.com"));

        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(invRepo, userRepository: userRepo);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, clientId.Value, DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetClientDashboard_WhenDashboardBuilderFails_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(CreateAcceptedInvitation(clientId, dietologistId));

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));

        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(invRepo, new FailingDashboardSnapshotBuilder(), userRepo);

        Result<DashboardSnapshotModel> result = await handler.Handle(
            new GetDietologistClientDashboardQuery(dietologistId.Value, clientId.Value, DateTime.UtcNow, DateTo: null, 1, 10, "en", 7),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.AccessDenied", result.Error.Code);
    }

    [Fact]
    public async Task GetClientGoals_WithNullUserId_ReturnsFailure() {
        GetClientGoalsQueryHandler handler = CreateGetClientGoalsHandler();

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientGoals_WhenNoAccess_ReturnsFailure() {
        GetClientGoalsQueryHandler handler = CreateGetClientGoalsHandler();

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientGoals_WhenDietologistEmailLookupFails_ReturnsFailure() {
        var service = new GetClientGoalsQueryHandler(new InMemoryInvitationRepository(), new InMemoryUserRepository(), new InMemoryUserRepository());

        Result<ClientGoalsModel> result = await service.Handle(new GetClientGoalsQuery(UserId.New().Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientGoals_WithEmptyClientId_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        var service = new GetClientGoalsQueryHandler(new InMemoryInvitationRepository(), userRepo, userRepo);

        Result<ClientGoalsModel> result = await service.Handle(new GetClientGoalsQuery(dietologistId.Value, Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientGoals_WhenDietologistHasNoRelationshipWithClient_ReturnsAccessDenied() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet-no-relationship@example.com"));
        userRepo.Seed(CreateUser(clientId, "client-no-relationship@example.com"));
        GetClientGoalsQueryHandler handler = CreateGetClientGoalsHandler(userRepository: userRepo);

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(dietologistId.Value, clientId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.AccessDenied", result.Error.Code);
    }

    [Fact]
    public async Task GetClientGoals_WhenGoalsDenied_DoesNotReadClientGoals() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var noGoalsPermissions = new DietologistPermissions(ShareMeals: true, ShareStatistics: true, ShareWeight: true, ShareWaist: true, ShareGoals: false, ShareHydration: true);
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId, noGoalsPermissions);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        IUserClientGoalsReadService goals = Substitute.For<IUserClientGoalsReadService>();
        var users = new DietologistUserContextService(userRepo, userRepo, goals);
        var handler = new GetClientGoalsQueryHandler(invRepo, users, userRepo);

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(dietologistId.Value, clientId.Value), CancellationToken.None);

        ResultAssert.Failure(result, "Dietologist.PermissionDenied");
        await goals.DidNotReceive().GetClientGoalsAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetClientGoals_WithAccess_ReturnsAllSharedTargetsForRequestedClient() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        IUserClientGoalsReadService goals = Substitute.For<IUserClientGoalsReadService>();
        goals.GetClientGoalsAsync(clientId, CancellationToken.None)
            .Returns(Result.Success(new UserClientGoalsModel(2100, 125, 65, 220, 30, 2300, HydrationGoal: null, 71, 82, 9000)));
        var users = new DietologistUserContextService(userRepo, userRepo, goals);
        var handler = new GetClientGoalsQueryHandler(invRepo, users, userRepo);

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(dietologistId.Value, clientId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new ClientGoalsModel(clientId.Value, 2100, 125, 65, 220, 30, 2300, HydrationGoal: null, 71, 82, 9000), result.Value);
    }

    [Theory]
    [InlineData("revoked", "Dietologist.AccessDenied")]
    [InlineData("reconnected", "Dietologist.AccessDenied")]
    [InlineData("permission", "Dietologist.PermissionDenied")]
    public async Task GetClientGoals_DiscardsReadWhenAccessChangesBeforeReturning(string change, string error) {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        var invitations = new InMemoryInvitationRepository();
        invitations.Seed(invitation);
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(dietologistId, "diet@example.com"));
        IUserClientGoalsReadService goals = Substitute.For<IUserClientGoalsReadService>();
        goals.GetClientGoalsAsync(clientId, CancellationToken.None).Returns(_ => {
            if (change is "permission") {
                invitation.UpdatePermissions(invitation.GetPermissions() with { ShareGoals = false });
            } else {
                invitation.Revoke();
                if (change is "reconnected") {
                    invitations.Seed(CreateAcceptedInvitation(clientId, dietologistId));
                }
            }
            return Result.Success(new UserClientGoalsModel(2100, 125, 65, 220, 30, 2300, HydrationGoal: null, 71, 82, 9000));
        });
        var handler = new GetClientGoalsQueryHandler(invitations, new DietologistUserContextService(users, users, goals), users);

        ResultAssert.Failure(await handler.Handle(
            new GetClientGoalsQuery(dietologistId.Value, clientId.Value), CancellationToken.None), error);
        await goals.Received(1).GetClientGoalsAsync(clientId, CancellationToken.None);
    }

    [Fact]
    public async Task GetClientGoals_WhenDietologistDeleted_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(CreateAcceptedInvitation(clientId, dietologistId));

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(dietologistId, "diet@example.com"));
        userRepo.Seed(CreateUser(clientId, "client@example.com"));

        GetClientGoalsQueryHandler handler = CreateGetClientGoalsHandler(invRepo, userRepo);

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(dietologistId.Value, clientId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetClientGoals_WhenClientMissing_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(CreateAcceptedInvitation(clientId, dietologistId));

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));

        GetClientGoalsQueryHandler handler = CreateGetClientGoalsHandler(invRepo, userRepo);

        Result<ClientGoalsModel> result = await handler.Handle(
            new GetClientGoalsQuery(dietologistId.Value, clientId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Dietologist.AccessDenied", result.Error.Code);
    }

    [Fact]
    public async Task GetMyRecommendations_WithNullUserId_ReturnsFailure() {
        GetMyRecommendationsQueryHandler handler = CreateGetMyRecommendationsHandler();

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetMyRecommendationsQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyRecommendations_WithValidUser_ReturnsRecommendations() {
        var userId = UserId.New();
        User user = CreateUser(userId);
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(user);

        var rec1 = Recommendation.Create(UserId.New(), userId, "Rec 1");
        var rec2 = Recommendation.Create(UserId.New(), userId, "Rec 2");
        var recRepo = new InMemoryRecommendationRepository();
        recRepo.Seed(rec1);
        recRepo.Seed(rec2);

        GetMyRecommendationsQueryHandler handler = CreateGetMyRecommendationsHandler(recRepo, userRepo);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetMyRecommendationsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.Count);
    }

    [Fact]
    public async Task GetMyRecommendations_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(userId));

        GetMyRecommendationsQueryHandler handler = CreateGetMyRecommendationsHandler(currentUserAccessService: userRepo);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetMyRecommendationsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WithNullUserId_ReturnsFailure() {
        GetRecommendationsForClientQueryHandler handler = CreateGetRecommendationsForClientHandler();

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetRecommendationsForClientQuery(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyRecommendations_WhenCurrentUserAccessFails_ReturnsFailure() {
        var service = new GetMyRecommendationsQueryHandler(new InMemoryRecommendationRepository(), new InMemoryUserRepository());

        Result<IReadOnlyList<RecommendationModel>> result = await service.Handle(new GetMyRecommendationsQuery(UserId.New().Value), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WhenDietologistAccessFails_ReturnsFailure() {
        var service = new GetRecommendationsForClientQueryHandler(new InMemoryInvitationRepository(), new InMemoryRecommendationRepository(), new InMemoryUserRepository());

        Result<IReadOnlyList<RecommendationModel>> result = await service.Handle(new GetRecommendationsForClientQuery(UserId.New().Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WithEmptyClientId_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        var service = new GetRecommendationsForClientQueryHandler(new InMemoryInvitationRepository(), new InMemoryRecommendationRepository(), userRepo);

        Result<IReadOnlyList<RecommendationModel>> result = await service.Handle(new GetRecommendationsForClientQuery(dietologistId.Value, Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WhenNoAccess_ReturnsFailure() {
        var dietologistId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetRecommendationsForClientQueryHandler handler = CreateGetRecommendationsForClientHandler(currentUserAccessService: userRepo);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetRecommendationsForClientQuery(dietologistId.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WithAccess_ReturnsRecommendations() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        var rec = Recommendation.Create(dietologistId, clientId, "Eat well");
        var recRepo = new InMemoryRecommendationRepository();
        recRepo.Seed(rec);

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(dietologistId, "diet@example.com"));
        GetRecommendationsForClientQueryHandler handler = CreateGetRecommendationsForClientHandler(invRepo, recRepo, userRepo);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetRecommendationsForClientQuery(dietologistId.Value, clientId.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(result.Value);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WhenDietologistDeleted_ReturnsFailure() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(CreateAcceptedInvitation(clientId, dietologistId));

        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(dietologistId, "diet@example.com"));

        GetRecommendationsForClientQueryHandler handler = CreateGetRecommendationsForClientHandler(invRepo, currentUserAccessService: userRepo);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetRecommendationsForClientQuery(dietologistId.Value, clientId.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetMyDietologistRelationship_WithNullUserId_ReturnsFailure() {
        GetMyDietologistRelationshipQueryHandler handler = CreateGetMyDietologistRelationshipHandler();

        Result<DietologistRelationshipModel?> result = await handler.Handle(
            new GetMyDietologistRelationshipQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetMyDietologistRelationship_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateDeletedUser(userId));

        GetMyDietologistRelationshipQueryHandler handler = CreateGetMyDietologistRelationshipHandler(currentUserAccessService: userRepo);

        Result<DietologistRelationshipModel?> result = await handler.Handle(
            new GetMyDietologistRelationshipQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AccountDeleted", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetMyDietologistRelationship_WhenPendingInvitationExists_ReturnsRelationship() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(userId));

        DietologistInvitation invitation = CreatePendingInvitation(userId, "diet@example.com");
        var invRepo = new InMemoryInvitationRepository();
        invRepo.Seed(invitation);

        GetMyDietologistRelationshipQueryHandler handler = CreateGetMyDietologistRelationshipHandler(invRepo, userRepo);

        Result<DietologistRelationshipModel?> result = await handler.Handle(
            new GetMyDietologistRelationshipQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(result.Value);
        Assert.Equal(invitation.Id.Value, result.Value.InvitationId);
        Assert.Equal(DietologistInvitationStatus.Pending.ToString(), result.Value.Status);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WhenEmailLookupFails_ReturnsFailure() {
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler();

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(UserId.New().Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetInvitationForCurrentUser_WithEmptyInvitationId_ReturnsFailure() {
        var userId = UserId.New();
        var userRepo = new InMemoryUserRepository();
        userRepo.Seed(CreateUser(userId, "diet@example.com"));
        GetInvitationForCurrentUserQueryHandler handler = CreateGetInvitationForCurrentUserHandler(
            userContextService: userRepo);

        Result<DietologistInvitationForCurrentUserModel> result = await handler.Handle(
            new GetInvitationForCurrentUserQuery(userId.Value, Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyDietologist_WhenCurrentUserAccessFails_ReturnsFailure() {
        var service = new GetMyDietologistQueryHandler(new InMemoryInvitationRepository(), new InMemoryUserRepository());

        Result<DietologistInfoModel?> result = await service.Handle(new GetMyDietologistQuery(UserId.New().Value), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyClients_WhenCurrentUserAccessFails_ReturnsFailure() {
        var service = new DietologistInvitationReadService(new InMemoryInvitationRepository(), new InMemoryUserRepository(), TimeProvider.System);

        Result<IReadOnlyList<ClientSummaryModel>> result = await service.GetMyClientsAsync(
            UserId.New(),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetMyRelationship_WhenCurrentUserAccessFails_ReturnsFailure() {
        var service = new DietologistInvitationReadService(new InMemoryInvitationRepository(), new InMemoryUserRepository(), TimeProvider.System);

        Result<DietologistRelationshipModel?> result = await service.GetMyRelationshipAsync(
            UserId.New(),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task ProfileDietologistReadService_WhenRelationshipExists_MapsConsumerOwnedProjection() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var invitationRepository = new InMemoryInvitationRepository();
        invitationRepository.Seed(CreateAcceptedInvitation(clientId, dietologistId));
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(clientId, "client-profile@example.com"));
        var service = new DietologistInvitationReadService(invitationRepository, users, TimeProvider.System);

        Result<ProfileDietologistRelationshipModel?> result = await ((IProfileDietologistReadService)service)
            .GetRelationshipAsync(clientId, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(result.Value);
        Assert.Multiple(
            () => Assert.Equal(dietologistId.Value, result.Value.DietologistUserId),
            () => Assert.True(result.Value.Permissions.ShareMeals),
            () => Assert.True(result.Value.Permissions.ShareFasting));
    }

    [Fact]
    public async Task ProfileDietologistReadService_WhenAccessFails_PropagatesFailure() {
        var service = new DietologistInvitationReadService(new InMemoryInvitationRepository(), new InMemoryUserRepository(), TimeProvider.System);

        Result<ProfileDietologistRelationshipModel?> result = await ((IProfileDietologistReadService)service)
            .GetRelationshipAsync(UserId.New(), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }

    [Fact]
    public async Task GetMyRecommendations_WithSecondPage_ReturnsOnlyRequestedClientPage() {
        var clientId = UserId.New();
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(clientId));
        var recommendations = new InMemoryRecommendationRepository();
        recommendations.Seed(Recommendation.Create(UserId.New(), UserId.New(), "Other client"));
        recommendations.Seed(Recommendation.Create(UserId.New(), clientId, "First page"));
        var second = Recommendation.Create(UserId.New(), clientId, "Second page");
        recommendations.Seed(second);
        GetMyRecommendationsQueryHandler handler = CreateGetMyRecommendationsHandler(recommendations, users);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetMyRecommendationsQuery(clientId.Value, Page: 2, Limit: 1), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(second.Id.Value, Assert.Single(result.Value).Id);
    }

    [Fact]
    public async Task GetMyRecommendations_UnreadOnlyAppliesToTheSelectedClientAndArchiveBeforePaging() {
        var clientId = UserId.New();
        var dietologistId = UserId.New();
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(clientId));
        var recommendations = new InMemoryRecommendationRepository();
        DietologistInvitation invitation = CreateAcceptedInvitation(clientId, dietologistId);
        var read = Recommendation.Create(dietologistId, clientId, "Opened", invitation.Id);
        read.MarkAsRead();
        var unread = Recommendation.Create(dietologistId, clientId, "New", invitation.Id);
        recommendations.Seed(Recommendation.Create(dietologistId, UserId.New(), "Another client"));
        recommendations.Seed(Recommendation.Create(dietologistId, clientId, "Archived"));
        recommendations.Seed(read);
        recommendations.Seed(unread);
        GetMyRecommendationsQueryHandler handler = CreateGetMyRecommendationsHandler(recommendations, users);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetMyRecommendationsQuery(clientId.Value, Limit: 1, Archived: false, UnreadOnly: true), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(unread.Id.Value, Assert.Single(result.Value).Id);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WithSecondPage_PreservesRelationshipScope() {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var invitations = new InMemoryInvitationRepository();
        invitations.Seed(CreateAcceptedInvitation(clientId, dietologistId));
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(dietologistId, "diet@example.com"));
        var recommendations = new InMemoryRecommendationRepository();
        recommendations.Seed(Recommendation.Create(UserId.New(), clientId, "Other specialist"));
        recommendations.Seed(Recommendation.Create(dietologistId, UserId.New(), "Other client"));
        recommendations.Seed(Recommendation.Create(dietologistId, clientId, "First page"));
        var second = Recommendation.Create(dietologistId, clientId, "Second page");
        recommendations.Seed(second);
        GetRecommendationsForClientQueryHandler handler = CreateGetRecommendationsForClientHandler(invitations, recommendations, users);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetRecommendationsForClientQuery(dietologistId.Value, clientId.Value, Page: 2, Limit: 1), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(second.Id.Value, Assert.Single(result.Value).Id);
    }

    [Theory]
    [InlineData(0, 0, 50)]
    [InlineData(-1, 1000, 100)]
    public async Task GetMyRecommendations_WithInvalidPaging_NormalizesAndBoundsPageSize(int page, int limit, int expectedCount) {
        var clientId = UserId.New();
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(clientId));
        var recommendations = new InMemoryRecommendationRepository();
        for (int index = 0; index < 101; index++) {
            recommendations.Seed(Recommendation.Create(UserId.New(), clientId, "Pagination recommendation"));
        }
        GetMyRecommendationsQueryHandler handler = CreateGetMyRecommendationsHandler(recommendations, users);

        Result<IReadOnlyList<RecommendationModel>> result = await handler.Handle(
            new GetMyRecommendationsQuery(clientId.Value, page, limit), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(expectedCount, result.Value.Count);
    }

}
