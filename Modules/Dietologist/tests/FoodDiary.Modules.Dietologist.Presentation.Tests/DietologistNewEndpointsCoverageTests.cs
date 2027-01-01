using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyRecommendations;
using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Presentation.Api.Requests;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.ArchiveRecommendationTemplate;
using FoodDiary.Modules.Dietologist.Application.Commands.BulkCreateRecommendations;
using FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;
using FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendationComment;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.CreateRecommendationTemplate;
using FoodDiary.Modules.Dietologist.Application.Commands.MarkRecommendationRead;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.UpdateRecommendationTemplate;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientTasksForDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTaskPlan;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTasks;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationComments;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Queries.SearchRecommendationTemplates;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Presentation.Controllers;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

#pragma warning disable MA0003

namespace FoodDiary.Modules.Dietologist.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class DietologistNewEndpointsCoverageTests {
    private static readonly DateTime UtcNow = new(2026, 7, 25, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void DietologistRequests_MapCommandsAndQueries() {
        var userId = Guid.NewGuid();
        var clientId = Guid.NewGuid();
        var taskId = Guid.NewGuid();
        var mealId = Guid.NewGuid();
        var date = new DateOnly(2026, 7, 26);
        var templateId = Guid.NewGuid();
        var recommendationId = Guid.NewGuid();
        var signalRequest = new SetAttentionSignalStateHttpRequest(
            clientId,
            "Snooze",
            UtcNow.AddDays(1));
        var attentionQuery = new GetAttentionSignalsHttpQuery(4, 30, 5, 4, 21);
        SetAttentionSignalStateCommand signalCommand = signalRequest.ToCommand(userId, "signal");
        GetAttentionSignalsQuery query = attentionQuery.ToQuery(userId);
        CreateClientTaskCommand createTask = new CreateClientTaskHttpRequest(
            "Task",
            "Details",
            null, DueDate: date, MealType: "Lunch", RequiresPhoto: true).ToCommand(userId, clientId);
        ChangeClientTaskStatusCommand changeTask =
            new ChangeClientTaskStatusHttpRequest("Completed", mealId, UtcNow).ToCommand(userId, taskId);
        CreateRecommendationTemplateCommand createTemplate =
            new RecommendationTemplateHttpRequest("Name", "Text").ToCreateTemplateCommand(userId);
        UpdateRecommendationTemplateCommand updateTemplate =
            new RecommendationTemplateHttpRequest("Updated", "Updated text")
                .ToUpdateTemplateCommand(templateId, userId);
        BulkCreateRecommendationsCommand bulk = new BulkCreateRecommendationsHttpRequest(
            [clientId],
            "Recommendation",
            "key").ToCommand(userId);
        CreateRecommendationCommentCommand createComment =
            new CreateRecommendationCommentHttpRequest("Comment").ToCommand(userId, recommendationId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(4, query.InactivityDays),
            () => Assert.Equal(30, query.CalorieDeviationPercent),
            () => Assert.Equal(5, query.SustainedDays),
            () => Assert.Equal(4, query.WeightChangePercent),
            () => Assert.Equal(21, query.LookbackDays),
            () => Assert.Equal("signal", signalCommand.SignalId),
            () => Assert.Equal(clientId, signalCommand.ClientUserId),
            () => Assert.Equal("Snooze", signalCommand.Action),
            () => Assert.Equal("Task", createTask.Title),
            () => Assert.Equal(clientId, createTask.ClientUserId),
            () => Assert.Equal(date, createTask.DueDate),
            () => Assert.Equal("Lunch", createTask.MealType),
            () => Assert.True(createTask.RequiresPhoto),
            () => Assert.Equal(date, userId.ToMyClientTasksQuery(new GetMyClientTasksHttpQuery(DiaryDate: date)).Filter?.DiaryDate),
            () => Assert.Equal(mealId, changeTask.MealId),
            () => Assert.Equal(UtcNow, changeTask.ExpectedStatusChangedAtUtc),
            () => Assert.Equal(taskId, changeTask.TaskId),
            () => Assert.Equal(ClientTaskStatus.Completed.ToString(), changeTask.Status),
            () => Assert.Equal("Name", createTemplate.Name),
            () => Assert.Equal(templateId, updateTemplate.TemplateId),
            () => Assert.Equal("key", bulk.IdempotencyKey),
            () => Assert.Equal("Comment", createComment.Text),
            () => Assert.Equal(recommendationId, createComment.RecommendationId),
            () => Assert.Equal(taskId, taskId.ToCancelClientTaskCommand(userId).TaskId),
            () => Assert.Equal(clientId, clientId.ToClientTasksQuery(userId).ClientUserId),
            () => Assert.Equal(userId, userId.ToMyClientTasksQuery().UserId),
            () => Assert.Equal(templateId, templateId.ToArchiveTemplateCommand(userId).TemplateId),
            () => Assert.Equal("search", userId.ToSearchTemplatesQuery("search", true).Search),
            () => Assert.Equal(recommendationId, recommendationId.ToRecommendationCommentsQuery(userId, 2, 25).RecommendationId));
    }

    [Fact]
    public async Task AttentionController_CoversBothEndpoints() {
        var userId = Guid.NewGuid();
        AttentionSignalModel signal =
            new("signal", Guid.NewGuid(), "Client", "Type", "High", "Reason", UtcNow, UtcNow.AddDays(1));
        IRequest<Result<IReadOnlyList<AttentionSignalModel>>>? getRequest = null;
        ISender getSender = SubstituteSender.Create(
            Result.Success<IReadOnlyList<AttentionSignalModel>>([signal]),
            request => getRequest = request);
        DietologistAttentionController getController = CreateController(
            new DietologistAttentionController(getSender));

        IActionResult get = await getController.GetAttentionSignals(
            userId,
            new GetAttentionSignalsHttpQuery());

        AttentionSignalHttpResponse response = Assert.Single(
            Assert.IsType<List<AttentionSignalHttpResponse>>(Assert.IsType<OkObjectResult>(get).Value));
        Assert.Multiple(
            () => Assert.Equal(signal.Id, response.Id),
            () => Assert.Equal(signal.ClientUserId, response.ClientUserId),
            () => Assert.Equal(signal.ClientDisplayName, response.ClientDisplayName),
            () => Assert.Equal(signal.Type, response.Type),
            () => Assert.Equal(signal.Severity, response.Severity),
            () => Assert.Equal(signal.Reason, response.Reason),
            () => Assert.Equal(signal.DetectedAtUtc, response.DetectedAtUtc),
            () => Assert.Equal(signal.SnoozedUntilUtc, response.SnoozedUntilUtc));
        Assert.IsType<GetAttentionSignalsQuery>(getRequest);

        IRequest<Result>? stateRequest = null;
        ISender stateSender = SubstituteSender.Create(Result.Success(), request => stateRequest = request);
        DietologistAttentionController stateController = CreateController(
            new DietologistAttentionController(stateSender));

        IActionResult state = await stateController.SetAttentionSignalState(
            "signal",
            userId,
            new SetAttentionSignalStateHttpRequest(signal.ClientUserId, "Acknowledge", null));

        Assert.IsType<NoContentResult>(state);
        Assert.IsType<SetAttentionSignalStateCommand>(stateRequest);
    }

    [Fact]
    public void MyTasks_PreservesDefaultHttpPageSize() {
        var userId = Guid.NewGuid();
        Assert.Equal(20, userId.ToMyClientTasksQuery().Limit);
        Assert.Equal(20, userId.ToMyClientTasksQuery(new GetMyClientTasksHttpQuery()).Limit);
        Assert.Equal(50, userId.ToMyClientTasksQuery(new GetMyClientTasksHttpQuery(Limit: 50)).Limit);
    }

    [Fact]
    public void TaskLinksAndDeadlineFilter_PreserveIdsAndNormalizeOffsets() {
        var userId = Guid.NewGuid();
        var taskId = Guid.NewGuid();
        var adviceId = Guid.NewGuid();
        var start = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.FromHours(3));
        GetMyClientTasksQuery query = userId.ToMyClientTasksQuery(new GetMyClientTasksHttpQuery(
            3, 25, taskId, adviceId, false, start, start.AddDays(1), OpenOnly: true));
        Assert.Equal(userId, query.UserId);
        Assert.Equal(3, query.Page);
        Assert.Equal(25, query.Limit);
        Assert.NotNull(query.Filter);
        Assert.Equal(taskId, query.Filter.TaskId);
        Assert.Equal(adviceId, query.Filter.RecommendationId);
        Assert.False(query.Filter.Archived);
        Assert.True(query.Filter.OpenOnly);
        Assert.False(query.Filter.UndatedOnly);
        Assert.Equal(start.UtcDateTime, query.Filter.FromUtc);
        Assert.Equal(start.UtcDateTime.AddDays(1), query.Filter.ToUtc);
        Assert.Equal(adviceId, new CreateClientTaskHttpRequest("Task", null, null, adviceId)
            .ToCommand(userId, Guid.NewGuid()).RecommendationId);
        var deadline = new DateOnly(2026, 12, 31);
        CreateClientTaskCommand dated = new CreateClientTaskHttpRequest("Task", null, null, adviceId, deadline)
            .ToCommand(userId, Guid.NewGuid());
        Assert.Equal(deadline, dated.DueDate);
        Assert.Null(dated.DueAtUtc);
    }

    [Fact]
    public async Task ClientTaskPlan_ConvertsEachBoundaryToUtcAndMapsTheInitialPages() {
        var userId = Guid.NewGuid();
        var start = new DateTimeOffset(2025, 10, 20, 0, 0, 0, TimeSpan.FromHours(2));
        var end = new DateTimeOffset(2025, 10, 27, 0, 0, 0, TimeSpan.FromHours(1));
        ClientTaskModel scheduled = CreateTaskModel() with { ClientUserId = userId, DueAtUtc = start.UtcDateTime };
        ClientTaskModel undated = CreateTaskModel() with { ClientUserId = userId, DueAtUtc = null };
        var plan = new ClientTaskPlanModel(scheduled, true, [undated], [scheduled]);
        IRequest<Result<ClientTaskPlanModel>>? sent = null;
        ClientTasksController controller = CreateController(new ClientTasksController(
            SubstituteSender.Create(Result.Success(plan), request => sent = request)));

        IActionResult result = await controller.GetMyTaskPlan(userId, start, end);

        GetMyClientTaskPlanQuery query = Assert.IsType<GetMyClientTaskPlanQuery>(sent);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(start.UtcDateTime, query.FromUtc);
        Assert.Equal(end.UtcDateTime, query.ToUtc);
        Assert.Equal(12, query.Limit);
        ClientTaskPlanHttpResponse response = Assert.IsType<ClientTaskPlanHttpResponse>(Assert.IsType<OkObjectResult>(result).Value);
        Assert.True(response.HasTasks);
        Assert.Equal(scheduled.ToHttpResponse(), response.Nearest);
        Assert.Equal(scheduled.ToHttpResponse(), Assert.Single(response.Scheduled));
        Assert.Equal(undated.ToHttpResponse(), Assert.Single(response.Undated));
    }

    [Fact]
    public async Task ClientTaskControllers_CoverAllEndpoints() {
        var userId = Guid.NewGuid();
        var clientId = Guid.NewGuid();
        ClientTaskModel model = CreateTaskModel() with {
            RecommendationId = Guid.NewGuid(),
            CanChangeStatus = true,
            DietologistFirstName = "Alex",
            DietologistLastName = "Fox",
        };

        IRequest<Result<IReadOnlyList<ClientTaskModel>>>? myRequest = null;
        ClientTasksController myController = CreateController(new ClientTasksController(
            SubstituteSender.Create(
                Result.Success<IReadOnlyList<ClientTaskModel>>([model]),
                request => myRequest = request)));
        IActionResult my = await myController.GetMyTasks(userId);
        ClientTaskHttpResponse task = Assert.Single(
            Assert.IsType<List<ClientTaskHttpResponse>>(Assert.IsType<OkObjectResult>(my).Value));
        Assert.Multiple(
            () => Assert.Equal(model.Id, task.Id),
            () => Assert.Equal(model.RecommendationId, task.RecommendationId),
            () => Assert.True(task.CanChangeStatus),
            () => Assert.Equal("Alex", task.DietologistFirstName),
            () => Assert.Equal("Fox", task.DietologistLastName),
            () => Assert.Equal(model.DietologistUserId, task.DietologistUserId),
            () => Assert.Equal(model.ClientUserId, task.ClientUserId),
            () => Assert.Equal(model.Title, task.Title),
            () => Assert.Equal(model.Details, task.Details),
            () => Assert.Equal(model.DueAtUtc, task.DueAtUtc),
            () => Assert.Equal("Open", task.Status),
            () => Assert.Equal(model.IsOverdue, task.IsOverdue),
            () => Assert.Equal(model.CreatedAtUtc, task.CreatedAtUtc),
            () => Assert.Equal(model.StatusChangedAtUtc, task.StatusChangedAtUtc));
        Assert.IsType<GetMyClientTasksQuery>(myRequest);

        IRequest<Result<ClientTaskModel>>? changeRequest = null;
        ClientTasksController changeController = CreateController(new ClientTasksController(
            SubstituteSender.Create(Result.Success(model), request => changeRequest = request)));
        IActionResult change = await changeController.ChangeStatus(
            model.Id,
            userId,
            new ChangeClientTaskStatusHttpRequest("Completed"));
        Assert.IsType<ClientTaskHttpResponse>(Assert.IsType<OkObjectResult>(change).Value);
        Assert.IsType<ChangeClientTaskStatusCommand>(changeRequest);

        IRequest<Result<IReadOnlyList<ClientTaskModel>>>? listRequest = null;
        ClientTaskModel moved = model with {
            Status = ClientTaskStatus.Completed,
            MealType = "Lunch",
            MealDate = DateOnly.FromDateTime(UtcNow),
            LinkedMealId = Guid.NewGuid(),
            LinkedMealDate = DateOnly.FromDateTime(UtcNow.AddDays(1)),
            CanViewMeals = true,
        };
        DietologistClientTasksController listController = CreateController(
            new DietologistClientTasksController(SubstituteSender.Create(
                Result.Success<IReadOnlyList<ClientTaskModel>>([moved]),
                request => listRequest = request)));
        var linkedAdvice = Guid.NewGuid();
        IActionResult list = await listController.GetTasksForClient(clientId, userId, recommendationId: linkedAdvice);
        ClientTaskHttpResponse linked = Assert.Single(Assert.IsType<List<ClientTaskHttpResponse>>(Assert.IsType<OkObjectResult>(list).Value));
        Assert.Equal(moved.MealDate, linked.MealDate);
        Assert.Equal(moved.LinkedMealId, linked.LinkedMealId);
        Assert.Equal(moved.LinkedMealDate, linked.LinkedMealDate);
        Assert.Equal(linkedAdvice, Assert.IsType<GetClientTasksForDietologistQuery>(listRequest).RecommendationId);

        IRequest<Result<ClientTaskModel>>? createRequest = null;
        DietologistClientTasksController createController = CreateController(
            new DietologistClientTasksController(SubstituteSender.Create(
                Result.Success(model),
                request => createRequest = request)));
        IActionResult create = await createController.CreateTask(
            clientId,
            userId,
            new CreateClientTaskHttpRequest("Task", "Details", UtcNow));
        Assert.IsType<ClientTaskHttpResponse>(Assert.IsType<CreatedResult>(create).Value);
        Assert.IsType<CreateClientTaskCommand>(createRequest);

        IRequest<Result<ClientTaskModel>>? cancelRequest = null;
        DietologistClientTasksController cancelController = CreateController(
            new DietologistClientTasksController(SubstituteSender.Create(
                Result.Success(model),
                request => cancelRequest = request)));
        IActionResult cancel = await cancelController.CancelTask(model.Id, userId, new CancelClientTaskHttpRequest(UtcNow));
        Assert.IsType<ClientTaskHttpResponse>(Assert.IsType<OkObjectResult>(cancel).Value);
        Assert.Equal(new CancelClientTaskCommand(userId, model.Id, UtcNow), Assert.IsType<CancelClientTaskCommand>(cancelRequest));
    }

    [Fact]
    public async Task RecommendationTemplatesController_CoversAllEndpoints() {
        var userId = Guid.NewGuid();
        RecommendationTemplateModel model = CreateTemplateModel();

        IRequest<Result<IReadOnlyList<RecommendationTemplateModel>>>? searchRequest = null;
        RecommendationTemplatesController searchController = CreateController(
            new RecommendationTemplatesController(SubstituteSender.Create(
                Result.Success<IReadOnlyList<RecommendationTemplateModel>>([model]),
                request => searchRequest = request)));
        IActionResult search = await searchController.Search(userId, "name", true);
        RecommendationTemplateHttpResponse template = Assert.Single(
            Assert.IsType<List<RecommendationTemplateHttpResponse>>(Assert.IsType<OkObjectResult>(search).Value));
        Assert.Multiple(
            () => Assert.Equal(model.Id, template.Id),
            () => Assert.Equal(model.Name, template.Name),
            () => Assert.Equal(model.Text, template.Text),
            () => Assert.Equal(model.IsArchived, template.IsArchived),
            () => Assert.Equal(model.CreatedAtUtc, template.CreatedAtUtc),
            () => Assert.Equal(model.ModifiedAtUtc, template.ModifiedAtUtc));
        Assert.IsType<SearchRecommendationTemplatesQuery>(searchRequest);

        IRequest<Result<RecommendationTemplateModel>>? createRequest = null;
        RecommendationTemplatesController createController = CreateController(
            new RecommendationTemplatesController(SubstituteSender.Create(
                Result.Success(model),
                request => createRequest = request)));
        IActionResult create = await createController.Create(
            userId,
            new RecommendationTemplateHttpRequest("Name", "Text"));
        Assert.IsType<RecommendationTemplateHttpResponse>(Assert.IsType<CreatedResult>(create).Value);
        Assert.IsType<CreateRecommendationTemplateCommand>(createRequest);

        IRequest<Result<RecommendationTemplateModel>>? updateRequest = null;
        RecommendationTemplatesController updateController = CreateController(
            new RecommendationTemplatesController(SubstituteSender.Create(
                Result.Success(model),
                request => updateRequest = request)));
        IActionResult update = await updateController.Update(
            model.Id,
            userId,
            new RecommendationTemplateHttpRequest("Updated", "Updated text"));
        Assert.IsType<RecommendationTemplateHttpResponse>(Assert.IsType<OkObjectResult>(update).Value);
        Assert.IsType<UpdateRecommendationTemplateCommand>(updateRequest);

        IRequest<Result>? archiveRequest = null;
        RecommendationTemplatesController archiveController = CreateController(
            new RecommendationTemplatesController(
                SubstituteSender.Create(Result.Success(), request => archiveRequest = request)));
        IActionResult archive = await archiveController.Archive(model.Id, userId);
        Assert.IsType<NoContentResult>(archive);
        Assert.IsType<ArchiveRecommendationTemplateCommand>(archiveRequest);
    }

    [Fact]
    public async Task BulkRecommendationsController_CreatesResponse() {
        var userId = Guid.NewGuid();
        var clientId = Guid.NewGuid();
        BulkRecommendationResultModel model = CreateBulkModel(clientId);
        IRequest<Result<BulkRecommendationResultModel>>? sentRequest = null;
        BulkRecommendationsController controller = CreateController(
            new BulkRecommendationsController(SubstituteSender.Create(
                Result.Success(model),
                request => sentRequest = request)));

        IActionResult result = await controller.Create(
            userId,
            new BulkCreateRecommendationsHttpRequest([clientId], "Text", "key"));

        BulkRecommendationResultHttpResponse response =
            Assert.IsType<BulkRecommendationResultHttpResponse>(Assert.IsType<OkObjectResult>(result).Value);
        BulkRecommendationRecipientResultHttpResponse recipient = Assert.Single(response.Recipients);
        Assert.Multiple(
            () => Assert.Equal("key", response.IdempotencyKey),
            () => Assert.Equal(clientId, recipient.ClientUserId),
            () => Assert.True(recipient.Succeeded),
            () => Assert.Equal(model.Recipients[0].RecommendationId, recipient.RecommendationId),
            () => Assert.NotNull(recipient.RecommendationId),
            () => Assert.False(recipient.WasAlreadyProcessed),
            () => Assert.Null(recipient.ErrorCode));
        Assert.IsType<BulkCreateRecommendationsCommand>(sentRequest);
    }

    [Fact]
    public async Task RecommendationsController_ListsAndCreatesCommentsWithAuthorDetails() {
        var userId = Guid.NewGuid();
        var recommendationId = Guid.NewGuid();
        RecommendationCommentModel comment = new(
            Guid.NewGuid(),
            recommendationId,
            userId,
            "Alex",
            "User",
            "alex@example.com",
            "Comment",
            UtcNow);
        IRequest<Result<PagedResponse<RecommendationCommentModel>>>? getRequest = null;
        RecommendationsController getController = CreateController(
            new RecommendationsController(SubstituteSender.Create(
                Result.Success(new PagedResponse<RecommendationCommentModel>([comment], 1, 20, 1, 1)),
                request => getRequest = request)));

        IActionResult get = await getController.GetComments(recommendationId, userId, new OffsetPaginationHttpQuery(), newestFirst: true);

        PagedHttpResponse<RecommendationCommentHttpResponse> page =
            Assert.IsType<PagedHttpResponse<RecommendationCommentHttpResponse>>(Assert.IsType<OkObjectResult>(get).Value);
        RecommendationCommentHttpResponse listed = Assert.Single(page.Data);
        GetRecommendationCommentsQuery query = Assert.IsType<GetRecommendationCommentsQuery>(getRequest);
        Assert.Multiple(
            () => Assert.True(query.NewestFirst),
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(recommendationId, query.RecommendationId),
            () => Assert.Equal(comment.Id, listed.Id),
            () => Assert.Equal(recommendationId, listed.RecommendationId),
            () => Assert.Equal(userId, listed.AuthorUserId),
            () => Assert.Equal("Alex", listed.AuthorFirstName),
            () => Assert.Equal("User", listed.AuthorLastName),
            () => Assert.Equal("alex@example.com", listed.AuthorEmail),
            () => Assert.Equal("Comment", listed.Text),
            () => Assert.Equal(UtcNow, listed.CreatedAtUtc));

        IRequest<Result<RecommendationCommentModel>>? createRequest = null;
        RecommendationsController createController = CreateController(
            new RecommendationsController(SubstituteSender.Create(
                Result.Success(comment),
                request => createRequest = request)));

        IActionResult create = await createController.CreateComment(
            recommendationId,
            userId,
            new CreateRecommendationCommentHttpRequest("Comment"));

        RecommendationCommentHttpResponse created =
            Assert.IsType<RecommendationCommentHttpResponse>(Assert.IsType<CreatedResult>(create).Value);
        CreateRecommendationCommentCommand command = Assert.IsType<CreateRecommendationCommentCommand>(createRequest);
        Assert.Multiple(
            () => Assert.Equal(listed, created),
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(recommendationId, command.RecommendationId),
            () => Assert.Equal("Comment", command.Text));
    }

    [Fact]
    public async Task RecommendationsController_MarkAsRead_SendsCommandAndReturnsNoContent() {
        var userId = Guid.NewGuid();
        var recommendationId = Guid.NewGuid();
        IRequest<Result>? sentRequest = null;
        RecommendationsController controller = CreateController(
            new RecommendationsController(SubstituteSender.Create(
                Result.Success(),
                request => sentRequest = request)));

        var visible = Guid.NewGuid();
        IActionResult result = await controller.MarkAsRead(recommendationId, userId, visible);

        Assert.IsType<NoContentResult>(result);
        MarkRecommendationReadCommand command = Assert.IsType<MarkRecommendationReadCommand>(sentRequest);
        Assert.Multiple(
            () => Assert.Equal(visible, command.LastCommentId),
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(recommendationId, command.RecommendationId));
    }

    [Fact]
    public async Task RecommendationsController_GetMyRecommendations_MapsResponse() {
        var userId = Guid.NewGuid();
        RecommendationModel recommendation = new(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Diet",
            "Ologist",
            "Text",
            IsRead: false,
            UtcNow,
            ReadAtUtc: null, CanComment: true, HasUnreadReplies: true, CommentCount: 5, LastCommentText: "Latest",
            LastCommentAtUtc: UtcNow, LastCommentAuthorUserId: Guid.NewGuid(), LastCommentId: Guid.NewGuid());
        RecommendationsController controller = CreateController(
            new RecommendationsController(SubstituteSender.Create(
                Result.Success<IReadOnlyList<RecommendationModel>>([recommendation]))));

        IActionResult result = await controller.GetMyRecommendations(userId);

        RecommendationHttpResponse item = Assert.Single(Assert.IsType<List<RecommendationHttpResponse>>(Assert.IsType<OkObjectResult>(result).Value));
        Assert.Multiple(
            () => Assert.True(item.CanComment),
            () => Assert.True(item.HasUnreadReplies),
            () => Assert.Equal(5, item.CommentCount),
            () => Assert.Equal("Latest", item.LastCommentText),
            () => Assert.Equal(UtcNow, item.LastCommentAtUtc),
            () => Assert.Equal(recommendation.LastCommentAuthorUserId, item.LastCommentAuthorUserId),
            () => Assert.Equal(recommendation.LastCommentId, item.LastCommentId));
    }

    [Theory]
    [InlineData(1, 50)]
    [InlineData(2, 10)]
    public async Task RecommendationsController_GetMyRecommendations_ForwardsPageAndLimit(int page, int limit) {
        IRequest<Result<IReadOnlyList<RecommendationModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<RecommendationModel>>([]), request => sentRequest = request);
        RecommendationsController controller = CreateController(new RecommendationsController(sender));
        var userId = Guid.NewGuid();

        var recommendationId = Guid.NewGuid();
        await controller.GetMyRecommendations(userId, new GetRecommendationsHttpQuery(page, limit), recommendationId, archived: true, unreadOnly: true);

        GetMyRecommendationsQuery query = Assert.IsType<GetMyRecommendationsQuery>(sentRequest);
        Assert.Equal(recommendationId, query.RecommendationId);
        Assert.True(query.Archived);
        Assert.True(query.UnreadOnly);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(page, query.Page);
        Assert.Equal(limit, query.Limit);
    }

    private static T CreateController<T>(T controller) where T : ControllerBase {
        controller.ControllerContext = new ControllerContext {
            HttpContext = new DefaultHttpContext(),
        };
        return controller;
    }

    private static ClientTaskModel CreateTaskModel() =>
        new(
            Guid.NewGuid(),
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Task",
            "Details",
            UtcNow.AddDays(1),
            ClientTaskStatus.Open,
            false,
            UtcNow,
            null);

    private static RecommendationTemplateModel CreateTemplateModel() =>
        new(Guid.NewGuid(), "Name", "Text", false, UtcNow, null);

    private static BulkRecommendationResultModel CreateBulkModel(Guid clientId) =>
        new(
            "key",
            [new BulkRecommendationRecipientResultModel.Created(clientId, Guid.NewGuid())]);
}
