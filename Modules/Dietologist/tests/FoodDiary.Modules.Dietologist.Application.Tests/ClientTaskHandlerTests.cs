using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FluentValidation.TestHelper;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;
using FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientTasksForDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTasks;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

#pragma warning disable MA0003

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskHandlerTests {
    private static readonly DateTime UtcNow = new(2026, 7, 25, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(null, true, true)]
    [InlineData("Lunch", false, false)]
    [InlineData("Breakfast, Lunch", true, true)]
    [InlineData("2", true, true)]
    [InlineData("", true, false)]
    public void CreateClientTask_RejectsIncompleteOrAmbiguousMealRequirements(
        string? type, bool withDate, bool photo) {
        var command = new CreateClientTaskCommand(Guid.NewGuid(), Guid.NewGuid(), "Meal", null, null,
            DueDate: withDate ? new DateOnly(2026, 7, 26) : null, MealType: type, RequiresPhoto: photo);

        new CreateClientTaskCommandValidator().TestValidate(command)
            .ShouldHaveValidationErrorFor(c => c.MealType);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("foreign")]
    [InlineData("yesterday")]
    [InlineData("tomorrow")]
    [InlineData("type")]
    [InlineData("photo")]
    [InlineData("calendar")]
    public async Task ChangeClientTaskStatus_RejectsUnmatchedOrInaccessibleDiaryMeals(string scenario) {
        MealTaskFixture fixture = await CreateMealTaskAsync(requiresPhoto: true);
        Guid? selected = scenario switch {
            "missing" => null,
            "foreign" => Guid.NewGuid(),
            _ => fixture.MealId,
        };
        if (scenario is "calendar") {
            fixture.Calendars.GetCalendarProfileAsync(fixture.Task.ClientUserId, Arg.Any<CancellationToken>())
                .Returns(Result.Failure<UserCalendarProfileModel>(DietologistErrors.AccessDenied));
        }
        DateTime date = scenario switch {
            "yesterday" => UtcNow.AddHours(8),
            "tomorrow" => UtcNow.AddHours(34),
            _ => UtcNow.AddHours(10),
        };
        fixture.Meals.FindAsync(fixture.Task.ClientUserId, fixture.MealId, Arg.Any<CancellationToken>())
            .Returns(new ClientTaskMealReadModel(date, scenario is "type" ? "Dinner" : "Lunch", scenario is not "photo"));

        var command = new ChangeClientTaskStatusCommand(fixture.Task.ClientUserId.Value, fixture.Task.Id.Value, "Completed", selected);
        Result<ClientTaskModel> result = await fixture.Handler.Handle(command, CancellationToken.None);

        ResultAssert.Failure(result, DietologistErrors.MealDoesNotMatchTask.Code);
        Assert.Equal(ClientTaskStatus.Open, fixture.Task.Status);
        Assert.Null(fixture.Task.StatusChangedAtUtc);
        await fixture.Notifications.DidNotReceiveWithAnyArgs().AddAsync(default!, default, default);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ChangeClientTaskStatus_LinksLocalMealOnceAndFencesUndoByCompletionVersion(bool photo) {
        MealTaskFixture fixture = await CreateMealTaskAsync(photo);
        // UTC July 25, 22:00 is July 26 on the client's calendar.
        fixture.Meals.FindAsync(fixture.Task.ClientUserId, fixture.MealId, Arg.Any<CancellationToken>())
            .Returns(new ClientTaskMealReadModel(UtcNow.AddHours(10), "Lunch", photo));
        var complete = new ChangeClientTaskStatusCommand(
            fixture.Task.ClientUserId.Value, fixture.Task.Id.Value, "Completed", fixture.MealId);
        ChangeClientTaskStatusCommand reopen = complete with { Status = "Open", MealId = null };

        Result<ClientTaskModel> first = await fixture.Handler.Handle(complete, CancellationToken.None);
        ResultAssert.Success(first);
        Assert.Multiple(
            () => Assert.Equal("Lunch", first.Value.MealType),
            () => Assert.Equal(photo, first.Value.RequiresPhoto),
            () => Assert.Equal(new DateOnly(2026, 7, 26), first.Value.MealDate),
            () => Assert.Equal(fixture.MealId, first.Value.LinkedMealId),
            () => Assert.False(first.Value.CanViewMeals));
        Result<ClientTaskModel> replay = await fixture.Handler.Handle(complete, CancellationToken.None);
        Assert.Equal(first.Value, replay.Value);
        Result<ClientTaskModel> replace = await fixture.Handler.Handle(complete with { MealId = Guid.NewGuid() }, CancellationToken.None);
        ResultAssert.Failure(replace, DietologistErrors.TaskStatusChanged.Code);
        ResultAssert.Failure(await fixture.Handler.Handle(reopen, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        await fixture.Notifications.Received(1).AddAsync(
            Arg.Any<NotificationRequest>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());

        ChangeClientTaskStatusCommand undo = reopen with { ExpectedStatusChangedAtUtc = first.Value.StatusChangedAtUtc };
        Result<ClientTaskModel> opened = await fixture.Handler.Handle(undo, CancellationToken.None);
        ResultAssert.Success(opened);
        Assert.Equal(ClientTaskStatus.Open, opened.Value.Status);
        Assert.Null(opened.Value.LinkedMealId);
        ResultAssert.Failure(await fixture.Handler.Handle(complete, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        Result<ClientTaskModel> second = await fixture.Handler.Handle(
            complete with { ExpectedStatusChangedAtUtc = opened.Value.StatusChangedAtUtc }, CancellationToken.None);
        ResultAssert.Success(second);
        ResultAssert.Failure(await fixture.Handler.Handle(undo, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        Assert.Equal(ClientTaskStatus.Completed, fixture.Task.Status);
        await fixture.Notifications.Received(3).AddAsync(
            Arg.Any<NotificationRequest>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    private sealed record MealTaskFixture(
        ClientTask Task,
        ChangeClientTaskStatusCommandHandler Handler,
        IClientTaskMealReader Meals,
        IUserCalendarProfileReadService Calendars,
        INotificationWriter Notifications,
        Guid MealId);

    private static async Task<MealTaskFixture> CreateMealTaskAsync(bool requiresPhoto) {
        var client = User.Create("client@example.com", "hash");
        var dietologist = User.Create("author@example.com", "hash");
        var invitation = DietologistInvitation.Create(client.Id, "author@example.com", "hash", DateTime.UtcNow.AddDays(1),
            new DietologistPermissions(ShareMeals: false));
        invitation.Accept(dietologist.Id);
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        calendars.GetCalendarProfileAsync(client.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserCalendarProfileModel(client.Id.Value, "Europe/Moscow")));
        IClientTaskWriteRepository repository = Substitute.For<IClientTaskWriteRepository>();
        ClientTask? added = null;
        repository.AddAsync(Arg.Any<ClientTask>(), Arg.Any<CancellationToken>()).Returns(call => added = call.Arg<ClientTask>());
        var create = new CreateClientTaskCommandHandler(repository, ForTask(invitation), Substitute.For<IRecommendationReadRepository>(),
            CreateUserContext(dietologist), Substitute.For<INotificationWriter>(), calendars, new FixedTimeProvider(UtcNow));
        var command = new CreateClientTaskCommand(dietologist.Id.Value, client.Id.Value, "Meal", null, null,
            DueDate: new DateOnly(2026, 7, 26), MealType: "Lunch", RequiresPhoto: requiresPhoto);
        ResultAssert.Success(await create.Handle(command, CancellationToken.None));
        Assert.NotNull(added);
        IClientTaskMealReader meals = Substitute.For<IClientTaskMealReader>();
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var change = new ChangeClientTaskStatusCommandHandler(CreateTaskRepository(added), ForTask(invitation),
            CreateUserContext(client), notifications, new FixedTimeProvider(UtcNow), meals, calendars);
        return new MealTaskFixture(added, change, meals, calendars, notifications, Guid.NewGuid());
    }

    [Theory]
    [InlineData("current")]
    [InlineData("reconnected")]
    [InlineData("foreign-client")]
    [InlineData("foreign-author")]
    [InlineData("missing")]
    public async Task CreateClientTask_LinksOnlyAdviceFromTheCurrentInvitation(string link) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologist.Id, clientId);
        var advice = Recommendation.Create(
            link is "foreign-author" ? UserId.New() : dietologist.Id,
            link is "foreign-client" ? UserId.New() : clientId,
            "Review your meal plan",
            link is "reconnected" ? DietologistInvitationId.New() : invitation.Id);
        IRecommendationReadRepository recommendations = Substitute.For<IRecommendationReadRepository>();
        recommendations.GetByIdAsync(advice.Id, false, Arg.Any<CancellationToken>())
            .Returns(link is "missing" ? null : advice);
        IClientTaskWriteRepository tasks = Substitute.For<IClientTaskWriteRepository>();
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var handler = new CreateClientTaskCommandHandler(tasks, ForTask(invitation), recommendations,
            CreateUserContext(dietologist), notifications, Substitute.For<IUserCalendarProfileReadService>(), new FixedTimeProvider(UtcNow));

        Result<ClientTaskModel> result = await handler.Handle(new CreateClientTaskCommand(
            dietologist.Id.Value, clientId.Value, "Share feedback", null, null, advice.Id.Value), CancellationToken.None);

        if (link is "current") {
            ResultAssert.Success(result);
            Assert.Equal(advice.Id.Value, result.Value.RecommendationId);
            Assert.True(result.Value.CanChangeStatus);
            await tasks.Received(1).AddAsync(Arg.Is<ClientTask>(task => task.RecommendationId == advice.Id), Arg.Any<CancellationToken>());
        } else {
            ResultAssert.Failure(result, DietologistErrors.AccessDenied.Code);
            await tasks.DidNotReceiveWithAnyArgs().AddAsync(default!, default);
            await notifications.DidNotReceiveWithAnyArgs().AddAsync(default!, default, default);
        }
    }

    [Fact]
    public async Task CreateClientTask_CreatesTaskAndNotifiesClient() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologist.Id, clientId);
        IClientTaskRepository tasks = Substitute.For<IClientTaskRepository>();
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        calendars.GetCalendarProfileAsync(clientId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserCalendarProfileModel(clientId.Value, "Pacific/Kiritimati")));
        var handler = new CreateClientTaskCommandHandler(
            tasks,
            ForTask(invitation),
            Substitute.For<IRecommendationReadRepository>(),
            CreateUserContext(dietologist),
            notifications,
            calendars,
            new FixedTimeProvider(UtcNow));
        DateTime dueAt = UtcNow.AddDays(1);

        Result<ClientTaskModel> result = await handler.Handle(
            new CreateClientTaskCommand(
                dietologist.Id.Value,
                clientId.Value,
                "  Keep a diary  ",
                "  Every meal  ",
                dueAt),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal("Keep a diary", result.Value.Title),
            () => Assert.Equal("Every meal", result.Value.Details),
            () => Assert.Equal(dueAt, result.Value.DueAtUtc),
            () => Assert.Equal(UserCalendar.DateAt(dueAt, "Pacific/Kiritimati"), result.Value.DueDate),
            () => Assert.Equal(ClientTaskStatus.Open, result.Value.Status),
            () => Assert.False(result.Value.IsOverdue));
        await calendars.Received(1).GetCalendarProfileAsync(clientId, Arg.Any<CancellationToken>());
        await tasks.Received(1).AddAsync(
            Arg.Is<ClientTask>(task => task != null && task.ClientUserId == clientId && task.InvitationId == invitation.Id),
            Arg.Any<CancellationToken>());
        await notifications.Received(1).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification != null && notification.UserId == clientId &&
                notification.Type == NotificationTypes.NewClientTask && notification.ReferenceId == result.Value.Id.ToString("D")),
            false,
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("Asia/Yekaterinburg", 2027, 1, 3, 0, 18, 59)]
    [InlineData("Asia/Kathmandu", 2028, 2, 29, 0, 18, 14)]
    [InlineData("America/New_York", 2026, 3, 8, 1, 3, 59)]
    [InlineData("America/New_York", 2026, 11, 1, 1, 4, 59)]
    [InlineData(null, 2026, 12, 31, 0, 23, 59)]
    public async Task CreateClientTask_CalendarDeadlineEndsOnClientDay(
        string? zone, int year, int month, int day, int dayOffset, int hour, int minute) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        IClientTaskWriteRepository tasks = Substitute.For<IClientTaskWriteRepository>();
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        using var cancellation = new CancellationTokenSource();
        calendars.GetCalendarProfileAsync(clientId, cancellation.Token)
            .Returns(Result.Success(new UserCalendarProfileModel(clientId.Value, zone)));
        var handler = new CreateClientTaskCommandHandler(
            tasks, ForTask(Accepted(dietologist.Id, clientId)), Substitute.For<IRecommendationReadRepository>(),
            CreateUserContext(dietologist), Substitute.For<INotificationWriter>(), calendars, new FixedTimeProvider(UtcNow));
        var date = new DateOnly(year, month, day);
        var command = new CreateClientTaskCommand(dietologist.Id.Value, clientId.Value, "Task", null, null, DueDate: date);

        Result<ClientTaskModel> result = await handler.Handle(command, cancellation.Token);

        ResultAssert.Success(result);
        DateTime expected = new DateTime(year, month, day, hour, minute, 59, 999, DateTimeKind.Utc).AddDays(dayOffset);
        Assert.Equal(expected, result.Value.DueAtUtc);
        Assert.Equal(date, result.Value.DueDate);
        Assert.Equal(UserCalendar.DateAt(result.Value.CreatedAtUtc, zone), result.Value.CreatedDate);
        await tasks.Received(1).AddAsync(Arg.Is<ClientTask>(task => task.DueAtUtc == expected), cancellation.Token);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("invalid")]
    [InlineData("blank")]
    [InlineData("maximum")]
    public async Task CreateClientTask_UnresolvableCalendarDoesNotCreateOrNotify(string scenario) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        IClientTaskWriteRepository tasks = Substitute.For<IClientTaskWriteRepository>();
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        string zone = scenario switch {
            "invalid" => "Invalid/Zone",
            "blank" => " ",
            _ => "UTC",
        };
        calendars.GetCalendarProfileAsync(clientId, Arg.Any<CancellationToken>()).Returns(scenario is "missing"
            ? Result.Failure<UserCalendarProfileModel>(new Error("Users.Missing", "Unavailable"))
            : Result.Success(new UserCalendarProfileModel(clientId.Value, zone)));
        var handler = new CreateClientTaskCommandHandler(
            tasks, ForTask(Accepted(dietologist.Id, clientId)), Substitute.For<IRecommendationReadRepository>(),
            CreateUserContext(dietologist), notifications, calendars, new FixedTimeProvider(UtcNow));
        DateOnly date = scenario is "maximum" ? DateOnly.MaxValue : new DateOnly(2026, 12, 30);
        var command = new CreateClientTaskCommand(dietologist.Id.Value, clientId.Value, "Task", null, null, DueDate: date);

        Result<ClientTaskModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Failure(result, scenario is "missing" ? DietologistErrors.AccessDenied.Code : DietologistErrors.InvalidTaskDeadline.Code);
        await tasks.DidNotReceiveWithAnyArgs().AddAsync(default!, default);
        await notifications.DidNotReceiveWithAnyArgs().AddAsync(default!, default, default);
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task CreateClientTask_ReturnsFailureForInvalidUserOrClient(
        bool failUser,
        bool emptyClient) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        IUserContextService userContext = failUser
            ? CreateFailingUserContext()
            : CreateUserContext(dietologist);
        var handler = new CreateClientTaskCommandHandler(
            Substitute.For<IClientTaskRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<IRecommendationReadRepository>(),
            userContext,
            Substitute.For<INotificationWriter>(),
            Substitute.For<IUserCalendarProfileReadService>(),
            new FixedTimeProvider(UtcNow));

        Result<ClientTaskModel> result = await handler.Handle(
            new CreateClientTaskCommand(
                dietologist.Id.Value,
                emptyClient ? Guid.Empty : Guid.NewGuid(),
                "Task",
                null,
                null),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CreateClientTask_WhenRelationshipIsInactive_ReturnsAccessDenied() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        var handler = new CreateClientTaskCommandHandler(
            Substitute.For<IClientTaskRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            Substitute.For<IRecommendationReadRepository>(),
            CreateUserContext(dietologist),
            Substitute.For<INotificationWriter>(),
            calendars,
            new FixedTimeProvider(UtcNow));

        Result<ClientTaskModel> result = await handler.Handle(
            new CreateClientTaskCommand(dietologist.Id.Value, Guid.NewGuid(), "Task", null, null, DueDate: new DateOnly(2026, 7, 26)),
            CancellationToken.None);

        ResultAssert.Failure(result, DietologistErrors.AccessDenied.Code);
        await calendars.DidNotReceiveWithAnyArgs().GetCalendarProfileAsync(default, default);
    }

    [Fact]
    public void CreateClientTaskValidator_ValidatesShape() {
        var validator = new CreateClientTaskCommandValidator();
        TestValidationResult<CreateClientTaskCommand> invalid = validator.TestValidate(
            new CreateClientTaskCommand(null, Guid.Empty, "", new string('x', 2001), null));
        TestValidationResult<CreateClientTaskCommand> valid = validator.TestValidate(
            new CreateClientTaskCommand(null, Guid.NewGuid(), new string('x', 200), null, null));
        TestValidationResult<CreateClientTaskCommand> unspecifiedDueAt = validator.TestValidate(
            new CreateClientTaskCommand(null, Guid.NewGuid(), "Task", null, new DateTime(2026, 8, 19)));
        var datedTask = new CreateClientTaskCommand(null, Guid.NewGuid(), "Task", null, null, DueDate: new DateOnly(2026, 7, 25));

        Assert.Multiple(
            () => invalid.ShouldHaveValidationErrorFor(command => command.ClientUserId),
            () => invalid.ShouldHaveValidationErrorFor(command => command.Title),
            () => invalid.ShouldHaveValidationErrorFor(command => command.Details),
            () => unspecifiedDueAt.ShouldHaveValidationErrorFor(command => command.DueAtUtc),
            () => validator.TestValidate(datedTask).ShouldNotHaveAnyValidationErrors(),
            () => validator.TestValidate(datedTask with { DueAtUtc = UtcNow }).ShouldHaveValidationErrorFor(command => command.DueDate),
            () => valid.ShouldNotHaveAnyValidationErrors());
    }

    [Fact]
    public async Task CancelClientTask_CancelsAndNotifiesOnce() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologist.Id, clientId);
        var task = ClientTask.Create(dietologist.Id, clientId, "Task", null, UtcNow.AddDays(-1), invitation.Id);
        IClientTaskRepository tasks = CreateTaskRepository(task);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        calendars.GetCalendarProfileAsync(clientId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserCalendarProfileModel(clientId.Value, "America/New_York")));
        var handler = new CancelClientTaskCommandHandler(
            tasks,
            ForTask(invitation),
            CreateUserContext(dietologist),
            notifications,
            new FixedTimeProvider(UtcNow),
            calendars);

        Result<ClientTaskModel> first = await handler.Handle(
            new CancelClientTaskCommand(dietologist.Id.Value, task.Id.Value),
            CancellationToken.None);
        Result<ClientTaskModel> second = await handler.Handle(
            new CancelClientTaskCommand(dietologist.Id.Value, task.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(first);
        ResultAssert.Success(second);
        Assert.Multiple(
            () => Assert.Equal(ClientTaskStatus.Cancelled, first.Value.Status),
            () => Assert.Equal(UserCalendar.DateAt(first.Value.StatusChangedAtUtc!.Value, "America/New_York"), first.Value.StatusChangedDate),
            () => Assert.Equal(first.Value.StatusChangedDate, second.Value.StatusChangedDate),
            () => Assert.False(first.Value.IsOverdue));
        await notifications.Received(1).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification != null && notification.UserId == clientId &&
                notification.Type == NotificationTypes.ClientTaskCancelled && notification.ReferenceId == task.Id.Value.ToString("D")),
            false,
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true, false, false)]
    [InlineData(false, true, false)]
    [InlineData(false, false, true)]
    public async Task CancelClientTask_RejectsInvalidAccessOrTask(
        bool failUser,
        bool emptyTask,
        bool missingTask) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        IClientTaskRepository tasks = Substitute.For<IClientTaskRepository>();
        if (!missingTask) {
            var otherTask = ClientTask.Create(UserId.New(), UserId.New(), "Task", null, null);
            tasks.GetByIdAsync(
                    Arg.Any<ClientTaskId>(),
                    false,
                    Arg.Any<CancellationToken>())
                .Returns(otherTask);
        }
        var handler = new CancelClientTaskCommandHandler(
            tasks,
            Substitute.For<IDietologistInvitationCreationRepository>(),
            failUser ? CreateFailingUserContext() : CreateUserContext(dietologist),
            Substitute.For<INotificationWriter>(),
            new FixedTimeProvider(UtcNow), Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> result = await handler.Handle(
            new CancelClientTaskCommand(dietologist.Id.Value, emptyTask ? Guid.Empty : Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task CancelClientTask_CompletionWhileWaitingForRelationshipLock_PreservesStatusAndSendsNothing() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologist.Id, clientId);
        var task = ClientTask.Create(dietologist.Id, clientId, "Task", null, UtcNow, invitation.Id);
        IClientTaskRepository tasks = CreateTaskRepository(task);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IDietologistInvitationCreationRepository invitations = ForTask(invitation);
        invitations.GetOpenForUpdateAsync(clientId, CancellationToken.None).Returns(_ => {
            task.Complete();
            return new[] { invitation };
        });
        var handler = new CancelClientTaskCommandHandler(
            tasks, invitations, CreateUserContext(dietologist), notifications, TimeProvider.System, Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> result = await handler.Handle(
            new CancelClientTaskCommand(dietologist.Id.Value, task.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result, DietologistErrors.TaskStatusChanged.Code);
        Assert.Equal(ClientTaskStatus.Completed, task.Status);
        Received.InOrder(() => {
            _ = tasks.GetByIdAsync(task.Id, asTracking: false, CancellationToken.None);
            _ = invitations.GetOpenForUpdateAsync(clientId, CancellationToken.None);
            _ = tasks.GetByIdAsync(task.Id, asTracking: true, CancellationToken.None);
        });
        await notifications.DidNotReceiveWithAnyArgs().AddAsync(default!);
    }

    [Fact]
    public async Task CancelClientTask_RequiresCurrentOpenRevisionEvenAfterCompletionAndReopen() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologist.Id, clientId);
        var task = ClientTask.Create(dietologist.Id, clientId, "Task", null, null, invitation.Id);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var handler = new CancelClientTaskCommandHandler(
            CreateTaskRepository(task), ForTask(invitation), CreateUserContext(dietologist), notifications, TimeProvider.System, Substitute.For<IUserCalendarProfileReadService>());
        var original = new CancelClientTaskCommand(dietologist.Id.Value, task.Id.Value);
        task.Complete();
        CancelClientTaskCommand completed = original with { ExpectedStatusChangedAtUtc = task.StatusChangedAtUtc };
        ResultAssert.Failure(await handler.Handle(completed, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        task.Reopen();
        DateTime? reopenedAt = task.StatusChangedAtUtc;
        ResultAssert.Failure(await handler.Handle(original, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        ResultAssert.Failure(await handler.Handle(completed, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        Assert.Multiple(
            () => Assert.Equal(ClientTaskStatus.Open, task.Status),
            () => Assert.Equal(reopenedAt, task.StatusChangedAtUtc));
        await notifications.DidNotReceiveWithAnyArgs().AddAsync(default!);

        ResultAssert.Success(await handler.Handle(
            original with { ExpectedStatusChangedAtUtc = reopenedAt }, CancellationToken.None));
        Assert.Equal(ClientTaskStatus.Cancelled, task.Status);
        await notifications.ReceivedWithAnyArgs(1).AddAsync(default!);
    }

    [Fact]
    public async Task CancelClientTask_WhenRelationshipIsInactive_ReturnsAccessDenied() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var task = ClientTask.Create(dietologist.Id, UserId.New(), "Task", null, null);
        var handler = new CancelClientTaskCommandHandler(
            CreateTaskRepository(task),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(dietologist),
            Substitute.For<INotificationWriter>(),
            new FixedTimeProvider(UtcNow), Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> result = await handler.Handle(
            new CancelClientTaskCommand(dietologist.Id.Value, task.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result, DietologistErrors.AccessDenied.Code);
    }

    [Fact]
    public async Task ChangeClientTaskStatus_CompletesAndReopensWithNotifications() {
        var client = User.Create("client@example.com", "hash");
        var dietologistId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologistId, client.Id);
        var task = ClientTask.Create(dietologistId, client.Id, "Task", null, UtcNow.AddDays(-1), invitation.Id);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var handler = new ChangeClientTaskStatusCommandHandler(
            CreateTaskRepository(task),
            ForTask(invitation),
            CreateUserContext(client),
            notifications,
            new FixedTimeProvider(UtcNow),
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> completed = await handler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, "Completed"),
            CancellationToken.None);
        Result<ClientTaskModel> unchanged = await handler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, "completed"),
            CancellationToken.None);
        ResultAssert.Success(completed);
        ResultAssert.Success(unchanged);
        var reopen = new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, "Open",
            ExpectedStatusChangedAtUtc: completed.Value.StatusChangedAtUtc);
        Result<ClientTaskModel> reopened = await handler.Handle(reopen, CancellationToken.None);
        ResultAssert.Success(reopened);
        Assert.Multiple(
            () => Assert.Equal(ClientTaskStatus.Completed, completed.Value.Status),
            () => Assert.False(completed.Value.IsOverdue),
            () => Assert.Equal(ClientTaskStatus.Open, reopened.Value.Status),
            () => Assert.True(reopened.Value.IsOverdue));
        await notifications.Received(2).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification != null && notification.UserId == dietologistId &&
                notification.ReferenceId == $"{client.Id.Value:D}|{task.Id.Value:D}"),
            false,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ChangeClientTaskStatus_OrdinaryTaskRejectsMissingAndStaleRevisionsAcrossTabs() {
        var client = User.Create("client@example.com", "hash");
        var dietologistId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologistId, client.Id);
        var task = ClientTask.Create(dietologistId, client.Id, "Task", null, null, invitation.Id);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var handler = new ChangeClientTaskStatusCommandHandler(
            CreateTaskRepository(task), ForTask(invitation), CreateUserContext(client), notifications,
            new FixedTimeProvider(UtcNow), Substitute.For<IClientTaskMealReader>(), Substitute.For<IUserCalendarProfileReadService>());
        var complete = new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, "Completed");

        task.Complete();
        ChangeClientTaskStatusCommand staleUndo = complete with { Status = "Open", ExpectedStatusChangedAtUtc = task.StatusChangedAtUtc };
        task.Reopen();
        ResultAssert.Failure(await handler.Handle(complete, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        Assert.Equal(ClientTaskStatus.Open, task.Status);
        task.Complete();
        DateTime? currentRevision = task.StatusChangedAtUtc;
        ResultAssert.Failure(await handler.Handle(staleUndo, CancellationToken.None), DietologistErrors.TaskStatusChanged.Code);
        ResultAssert.Failure(await handler.Handle(staleUndo with { ExpectedStatusChangedAtUtc = null }, CancellationToken.None),
            DietologistErrors.TaskStatusChanged.Code);
        Assert.Multiple(
            () => Assert.Equal(ClientTaskStatus.Completed, task.Status),
            () => Assert.Equal(currentRevision, task.StatusChangedAtUtc));
        await notifications.DidNotReceiveWithAnyArgs().AddAsync(default!, default, default);
    }

    [Theory]
    [InlineData(true, false, "Open")]
    [InlineData(false, true, "Open")]
    [InlineData(false, false, "Cancelled")]
    [InlineData(false, false, "not-a-status")]
    public async Task ChangeClientTaskStatus_RejectsInvalidInput(
        bool failUser,
        bool emptyTask,
        string status) {
        var client = User.Create("client@example.com", "hash");
        var dietologistId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologistId, client.Id);
        var task = ClientTask.Create(dietologistId, client.Id, "Task", null, null, invitation.Id);
        var handler = new ChangeClientTaskStatusCommandHandler(
            CreateTaskRepository(task),
            ForTask(invitation),
            failUser ? CreateFailingUserContext() : CreateUserContext(client),
            Substitute.For<INotificationWriter>(),
            new FixedTimeProvider(UtcNow),
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> result = await handler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, emptyTask ? Guid.Empty : task.Id.Value, status),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Theory]
    [InlineData("Open")]
    [InlineData("Completed")]
    public async Task ChangeClientTaskStatus_WhenTaskWasCancelled_ReturnsValidationWithoutSideEffects(string status) {
        var client = User.Create("client@example.com", "hash");
        var dietologistId = UserId.New();
        DietologistInvitation invitation = Accepted(dietologistId, client.Id);
        var task = ClientTask.Create(dietologistId, client.Id, "Task", null, null, invitation.Id);
        task.Cancel();
        DateTime? cancelledAt = task.StatusChangedAtUtc;
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var handler = new ChangeClientTaskStatusCommandHandler(
            CreateTaskRepository(task),
            ForTask(invitation),
            CreateUserContext(client),
            notifications,
            new FixedTimeProvider(UtcNow),
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> result = await handler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, status),
            CancellationToken.None);

        ResultAssert.Failure(result);
        ResultAssert.Failure(await handler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, status,
                ExpectedStatusChangedAtUtc: cancelledAt?.AddMicroseconds(-1)), CancellationToken.None),
            DietologistErrors.TaskStatusChanged.Code);
        Assert.Multiple(
            () => Assert.Equal(ErrorKind.Validation, result.Error.Kind),
            () => Assert.Equal(ClientTaskStatus.Cancelled, task.Status),
            () => Assert.Equal(cancelledAt, task.StatusChangedAtUtc));
        await notifications.DidNotReceive().AddAsync(
            Arg.Any<NotificationRequest>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ChangeClientTaskStatus_RejectsMissingForeignAndInaccessibleTask() {
        var client = User.Create("client@example.com", "hash");
        var foreign = ClientTask.Create(UserId.New(), UserId.New(), "Task", null, null);
        var missingHandler = new ChangeClientTaskStatusCommandHandler(
            Substitute.For<IClientTaskRepository>(),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(client),
            Substitute.For<INotificationWriter>(),
            new FixedTimeProvider(UtcNow),
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());
        var foreignHandler = new ChangeClientTaskStatusCommandHandler(
            CreateTaskRepository(foreign),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(client),
            Substitute.For<INotificationWriter>(),
            new FixedTimeProvider(UtcNow),
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());
        var own = ClientTask.Create(UserId.New(), client.Id, "Task", null, null);
        var inaccessibleHandler = new ChangeClientTaskStatusCommandHandler(
            CreateTaskRepository(own),
            Substitute.For<IDietologistInvitationCreationRepository>(),
            CreateUserContext(client),
            Substitute.For<INotificationWriter>(),
            new FixedTimeProvider(UtcNow),
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());

        Result<ClientTaskModel> missing = await missingHandler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, Guid.NewGuid(), "Open"),
            CancellationToken.None);
        Result<ClientTaskModel> foreignResult = await foreignHandler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, foreign.Id.Value, "Open"),
            CancellationToken.None);
        Result<ClientTaskModel> inaccessible = await inaccessibleHandler.Handle(
            new ChangeClientTaskStatusCommand(client.Id.Value, own.Id.Value, "Open"),
            CancellationToken.None);

        Assert.Multiple(
            () => ResultAssert.Failure(missing),
            () => ResultAssert.Failure(foreignResult),
            () => ResultAssert.Failure(inaccessible, DietologistErrors.AccessDenied.Code));
    }

    [Fact]
    public void ChangeClientTaskStatusValidator_ValidatesShape() {
        var validator = new ChangeClientTaskStatusCommandValidator();
        TestValidationResult<ChangeClientTaskStatusCommand> invalid = validator.TestValidate(
            new ChangeClientTaskStatusCommand(null, Guid.Empty, "Cancelled"));
        TestValidationResult<ChangeClientTaskStatusCommand> valid = validator.TestValidate(
            new ChangeClientTaskStatusCommand(null, Guid.NewGuid(), "completed"));

        Assert.Multiple(
            () => invalid.ShouldHaveValidationErrorFor(command => command.TaskId),
            () => invalid.ShouldHaveValidationErrorFor(command => command.Status),
            () => valid.ShouldNotHaveAnyValidationErrors());
    }

    [Fact]
    public async Task GetMyClientTasks_MapsOverdueState() {
        var client = User.Create("client@example.com", "hash");
        IClientTaskReadModelRepository tasks = Substitute.For<IClientTaskReadModelRepository>();
        tasks.GetByClientAsync(client.Id, 1, 50, null, Arg.Any<CancellationToken>())
            .Returns([
                CreateReadModel(UserId.New(), client.Id, ClientTaskStatus.Open, UtcNow.AddMinutes(-1)),
                CreateReadModel(UserId.New(), client.Id, ClientTaskStatus.Completed, UtcNow.AddMinutes(-1)),
                CreateReadModel(UserId.New(), client.Id, ClientTaskStatus.Open, UtcNow.AddMinutes(-1)) with { CanChangeStatus = false },
            ]);
        var handler = new GetMyClientTasksQueryHandler(
            tasks,
            CreateUserContext(client),
            new FixedTimeProvider(UtcNow));

        Result<IReadOnlyList<ClientTaskModel>> result = await handler.Handle(
            new GetMyClientTasksQuery(client.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(
            result.Value,
            task => Assert.True(task.IsOverdue),
            task => Assert.False(task.IsOverdue),
            task => {
                Assert.False(task.CanChangeStatus);
                Assert.False(task.IsOverdue);
            });
    }

    [Fact]
    public async Task GetMyClientTasks_WhenAccessFails_ReturnsFailure() {
        var handler = new GetMyClientTasksQueryHandler(
            Substitute.For<IClientTaskReadModelRepository>(),
            CreateFailingUserContext(),
            new FixedTimeProvider(UtcNow));

        Result<IReadOnlyList<ClientTaskModel>> result = await handler.Handle(
            new GetMyClientTasksQuery(Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetClientTasksForDietologist_FiltersBeforePagingForTheCurrentPair() {
        var dietologist = User.Create("linked@example.test", "hash");
        var clientId = UserId.New();
        var advice = Guid.NewGuid();
        IClientTaskReadModelRepository tasks = Substitute.For<IClientTaskReadModelRepository>();
        tasks.GetFilteredForDietologistAsync(dietologist.Id, clientId, new ClientTaskFilter(RecommendationId: advice), 2, 12, Arg.Any<CancellationToken>())
            .Returns([CreateReadModel(dietologist.Id, clientId, ClientTaskStatus.Open, null) with { RecommendationId = advice }]);
        var handler = new GetClientTasksForDietologistQueryHandler(
            tasks, CreateActiveInvitationRepository(dietologist.Id, clientId), CreateUserContext(dietologist), new FixedTimeProvider(UtcNow));

        Result<IReadOnlyList<ClientTaskModel>> result = await handler.Handle(
            new GetClientTasksForDietologistQuery(dietologist.Id.Value, clientId.Value, 2, 12, advice), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(advice, Assert.Single(result.Value).RecommendationId);
    }

    [Fact]
    public async Task GetClientTasksForDietologist_LooksUpNotificationTaskForCurrentPair() {
        var dietologist = User.Create("task@example.test", "hash");
        var clientId = UserId.New();
        ClientTaskReadModel task = CreateReadModel(dietologist.Id, clientId, ClientTaskStatus.Completed, UtcNow);
        IClientTaskReadModelRepository tasks = Substitute.For<IClientTaskReadModelRepository>();
        tasks.GetFilteredForDietologistAsync(dietologist.Id, clientId, new ClientTaskFilter(TaskId: task.Id), 1, 1, Arg.Any<CancellationToken>())
            .Returns([task]);
        var handler = new GetClientTasksForDietologistQueryHandler(
            tasks, CreateActiveInvitationRepository(dietologist.Id, clientId), CreateUserContext(dietologist), new FixedTimeProvider(UtcNow));

        Result<IReadOnlyList<ClientTaskModel>> result = await handler.Handle(
            new GetClientTasksForDietologistQuery(dietologist.Id.Value, clientId.Value, Limit: 1, TaskId: task.Id), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(task.Id, Assert.Single(result.Value).Id);
    }

    [Fact]
    public async Task GetClientTasksForDietologist_ReturnsMappedTasks() {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var clientId = UserId.New();
        var assigned = DateOnly.FromDateTime(UtcNow);
        var linkedMealId = Guid.NewGuid();
        IClientTaskReadModelRepository tasks = Substitute.For<IClientTaskReadModelRepository>();
        tasks.GetByDietologistAndClientAsync(dietologist.Id, clientId, 1, 50, Arg.Any<CancellationToken>())
            .Returns([
                CreateReadModel(dietologist.Id, clientId, ClientTaskStatus.Open, null),
                CreateReadModel(dietologist.Id, clientId, ClientTaskStatus.Completed, UtcNow) with {
                    MealType = "Lunch", MealDate = assigned, LinkedMealId = linkedMealId,
                    LinkedMealDate = assigned.AddDays(1), CanViewMeals = true,
                },
            ]);
        var handler = new GetClientTasksForDietologistQueryHandler(
            tasks,
            CreateActiveInvitationRepository(dietologist.Id, clientId),
            CreateUserContext(dietologist),
            new FixedTimeProvider(UtcNow));

        Result<IReadOnlyList<ClientTaskModel>> result = await handler.Handle(
            new GetClientTasksForDietologistQuery(dietologist.Id.Value, clientId.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Collection(result.Value,
            task => {
                Assert.Equal(clientId.Value, task.ClientUserId);
                Assert.True(task.CanChangeStatus);
                Assert.False(task.IsOverdue);
                Assert.Null(task.LinkedMealDate);
            },
            task => {
                Assert.False(task.CanChangeStatus);
                Assert.Equal(assigned, task.MealDate);
                Assert.Equal(linkedMealId, task.LinkedMealId);
                Assert.Equal(assigned.AddDays(1), task.LinkedMealDate);
            });
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task GetClientTasksForDietologist_RejectsInvalidAccessOrClient(
        bool failUser,
        bool emptyClient) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var handler = new GetClientTasksForDietologistQueryHandler(
            Substitute.For<IClientTaskReadModelRepository>(),
            Substitute.For<IDietologistInvitationReadModelRepository>(),
            failUser ? CreateFailingUserContext() : CreateUserContext(dietologist),
            new FixedTimeProvider(UtcNow));

        Result<IReadOnlyList<ClientTaskModel>> result = await handler.Handle(
            new GetClientTasksForDietologistQuery(
                dietologist.Id.Value,
                emptyClient ? Guid.Empty : Guid.NewGuid()),
            CancellationToken.None);

        if (failUser || emptyClient) {
            ResultAssert.Failure(result);
        } else {
            ResultAssert.Success(result);
        }
    }

    private static IClientTaskRepository CreateTaskRepository(ClientTask task) {
        IClientTaskRepository repository = Substitute.For<IClientTaskRepository>();
        repository.GetByIdAsync(task.Id, Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(task);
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

    private static IUserContextService CreateFailingUserContext() {
        IUserContextService service = Substitute.For<IUserContextService>();
        service.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(AuthenticationErrors.InvalidToken);
        return service;
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task EarlierRelationship_NeitherPartyCanChangeTask(bool legacy) {
        var dietologist = User.Create("dietologist@example.com", "hash");
        var client = User.Create("client@example.com", "hash");
        DietologistInvitation invitation = Accepted(dietologist.Id, client.Id);
        var task = ClientTask.Create(dietologist.Id, client.Id, "Task", null, null,
            legacy ? null : invitation.Id);
        task.Complete();
        invitation.Revoke();
        IDietologistInvitationCreationRepository next = ForTask(Accepted(dietologist.Id, client.Id));
        IClientTaskRepository tasks = CreateTaskRepository(task);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var reopen = new ChangeClientTaskStatusCommandHandler(tasks, next, CreateUserContext(client), notifications, TimeProvider.System,
            Substitute.For<IClientTaskMealReader>(),
            Substitute.For<IUserCalendarProfileReadService>());
        var cancel = new CancelClientTaskCommandHandler(tasks, next, CreateUserContext(dietologist), notifications, TimeProvider.System, Substitute.For<IUserCalendarProfileReadService>());

        ResultAssert.Failure(await reopen.Handle(new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, "Open"),
            CancellationToken.None), DietologistErrors.AccessDenied.Code);
        ResultAssert.Failure(await cancel.Handle(new CancelClientTaskCommand(dietologist.Id.Value, task.Id.Value),
            CancellationToken.None), DietologistErrors.AccessDenied.Code);
        Assert.Equal(ClientTaskStatus.Completed, task.Status);
        await notifications.DidNotReceiveWithAnyArgs().AddAsync(default!);
    }

    private static DietologistInvitation Accepted(UserId dietologistId, UserId clientId) {
        var invitation = DietologistInvitation.Create(clientId, "specialist@example.test", "hash", DateTime.UtcNow.AddDays(1),
            DietologistPermissions.AllEnabled);
        invitation.Accept(dietologistId);
        return invitation;
    }

    private static IDietologistInvitationCreationRepository ForTask(DietologistInvitation invitation) {
        IDietologistInvitationCreationRepository repository = Substitute.For<IDietologistInvitationCreationRepository>();
        repository.GetOpenForUpdateAsync(invitation.ClientUserId, Arg.Any<CancellationToken>())
            .Returns(new[] { invitation });
        return repository;
    }

    private static IDietologistInvitationReadModelRepository CreateActiveInvitationRepository(
        UserId dietologistId,
        UserId clientId) {
        IDietologistInvitationReadModelRepository repository = Substitute.For<IDietologistInvitationReadModelRepository>();
        repository.GetActiveByClientAndDietologistReadModelAsync(
                clientId,
                dietologistId,
                Arg.Any<CancellationToken>())
            .Returns(new DietologistInvitationReadModel(
                Guid.NewGuid(),
                clientId.Value,
                dietologistId.Value,
                "dietologist@example.com",
                "client@example.com",
                null,
                null,
                null,
                null,
                null,
                null,
                ActivityLevel.Moderate,
                "dietologist@example.com",
                null,
                null,
                DietologistInvitationStatus.Accepted,
                new DietologistPermissionsReadModel(true, true, true, true, true, true, true, true),
                UtcNow.AddDays(-10),
                UtcNow.AddDays(10),
                UtcNow.AddDays(-9)));
        return repository;
    }

    private static ClientTaskReadModel CreateReadModel(
        UserId dietologistId,
        UserId clientId,
        ClientTaskStatus status,
        DateTime? dueAtUtc) =>
        new(
            Guid.NewGuid(),
            dietologistId.Value,
            clientId.Value,
            "Task",
            "Details",
            dueAtUtc,
            status,
            UtcNow.AddDays(-2),
            status == ClientTaskStatus.Open ? null : UtcNow.AddDays(-1),
            CanChangeStatus: true);

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow, TimeSpan.Zero);
    }
}
