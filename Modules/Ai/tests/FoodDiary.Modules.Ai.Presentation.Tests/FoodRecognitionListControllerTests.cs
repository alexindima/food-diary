using FoodDiary.Modules.Ai.Application.Commands.DeleteFoodRecognition;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Queries.ListFoodRecognitions;
using FoodDiary.Mediator;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Modules.Ai.Presentation.Requests;
using FoodDiary.Modules.Ai.Presentation.Controllers;
using FoodDiary.Modules.Ai.Presentation.Responses;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Ai.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class FoodRecognitionListControllerTests {
    [Theory]
    [InlineData("Ai.RecognitionQueueFull")]
    [InlineData("Ai.QuotaExceeded")]
    [InlineData("Ai.TrialQuotaExceeded")]
    public async Task Start_ReturnsSpecificRateLimitReason(string code) {
        Error error = code switch {
            "Ai.RecognitionQueueFull" => AiErrors.RecognitionQueueFull(),
            "Ai.TrialQuotaExceeded" => AiErrors.TrialQuotaExceeded(),
            _ => AiErrors.QuotaExceeded(),
        };
        ISender sender = SubstituteSender.Create(Result.Failure<FoodRecognitionJobModel>(error), _ => { });
        var controller = new FoodRecognitionController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        ObjectResult response = Assert.IsType<ObjectResult>(await controller.Start(
            Guid.NewGuid(), new StartFoodRecognitionHttpRequest(Guid.NewGuid(), Guid.NewGuid())));
        Assert.Equal(StatusCodes.Status429TooManyRequests, response.StatusCode);
        Assert.Equal(code, Assert.IsType<ApiErrorHttpResponse>(response.Value).Error);
    }

    [Fact]
    public async Task List_PreservesLegacyArrayAndTenMostRecentJobsContract() {
        var owner = Guid.NewGuid();
        var job = new FoodRecognitionJobModel(Guid.NewGuid(), owner, Guid.NewGuid(), "https://example.com/image",
            Description: null, "Queued", DateTime.UtcNow, DateTime.UtcNow);
        var jobs = new PagedResponse<FoodRecognitionJobModel>([job], 1, 10, 2, 11);
        IRequest<Result<PagedResponse<FoodRecognitionJobModel>>>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success(jobs), request => sent = request);
        var controller = new FoodRecognitionController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        OkObjectResult result = Assert.IsType<OkObjectResult>(await controller.List(owner));

        ListFoodRecognitionsQuery query = Assert.IsType<ListFoodRecognitionsQuery>(sent);
        IReadOnlyList<FoodRecognitionJobHttpResponse> responses = Assert.IsAssignableFrom<IReadOnlyList<FoodRecognitionJobHttpResponse>>(result.Value);
        FoodRecognitionJobHttpResponse response = Assert.Single(responses);
        Assert.Multiple(
            () => Assert.Equal(owner, query.UserId),
            () => Assert.Equal(1, query.Page),
            () => Assert.Equal(10, query.Limit),
            () => Assert.Null(query.IsProductLabel),
            () => Assert.Equal(job.Id, response.Id),
            () => Assert.Equal(job.ImageUrl, response.ImageUrl));
    }

    [Fact]
    public async Task Delete_UsesAuthenticatedOwnerAndReturnsNoContent() {
        var owner = Guid.NewGuid();
        var id = Guid.NewGuid();
        IRequest<Result>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sent = request);
        var controller = new FoodRecognitionController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };
        Assert.IsType<NoContentResult>(await controller.Delete(owner, id));
        DeleteFoodRecognitionCommand command = Assert.IsType<DeleteFoodRecognitionCommand>(sent);
        Assert.Equal(owner, command.UserId);
        Assert.Equal(id, command.Id);
    }

    [Fact]
    public async Task ListPage_RequestsOwnedJobsAndMapsEachResult() {
        var owner = Guid.NewGuid();
        var image = new FoodRecognitionImageModel(Guid.NewGuid(), "https://example.com/label");
        var label = new ProductLabelModel("Yogurt", "Brand", 100, "g", 60, 5, 2, 6, Fiber: null, Alcohol: null, "label notes");
        var job = new FoodRecognitionJobModel(Guid.NewGuid(), owner, Guid.NewGuid(), "https://example.com/image", Description: null, "Queued", DateTime.UtcNow, DateTime.UtcNow,
            Vision: new FoodVisionModel([], ProductLabel: label), IsProductLabel: true, AdditionalImages: [image]);
        var jobs = new PagedResponse<FoodRecognitionJobModel>([job], 2, 20, 2, 21);
        IRequest<Result<PagedResponse<FoodRecognitionJobModel>>>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success(jobs), request => sent = request);
        var controller = new FoodRecognitionController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        OkObjectResult result = Assert.IsType<OkObjectResult>(await controller.ListPage(owner, new ListFoodRecognitionsHttpQuery(2, 20, IsProductLabel: true)));

        Assert.Equal(owner, Assert.IsType<ListFoodRecognitionsQuery>(sent).UserId);
        PagedHttpResponse<FoodRecognitionJobHttpResponse> page = Assert.IsType<PagedHttpResponse<FoodRecognitionJobHttpResponse>>(result.Value);
        Assert.Equal(21, page.TotalItems);
        Assert.Equal(2, page.Page);
        Assert.True(Assert.IsType<ListFoodRecognitionsQuery>(sent).IsProductLabel);
        FoodRecognitionJobHttpResponse response = Assert.Single(page.Data);
        Assert.Equal(job.Id, response.Id);
        Assert.Equal(job.Status, response.Status);
        FoodRecognitionImageHttpResponse mappedImage = Assert.Single(response.AdditionalImages!);
        Assert.Multiple(
            () => Assert.Equal(image.ImageAssetId, mappedImage.ImageAssetId),
            () => Assert.Equal(image.ImageUrl, mappedImage.ImageUrl),
            () => Assert.True(response.IsProductLabel),
            () => Assert.Equal(label.Name, response.Vision!.ProductLabel!.Name),
            () => Assert.Equal(label.Brand, response.Vision!.ProductLabel!.Brand),
            () => Assert.Equal(label.BaseAmount, response.Vision!.ProductLabel!.BaseAmount),
            () => Assert.Equal(label.BaseUnit, response.Vision!.ProductLabel!.BaseUnit),
            () => Assert.Equal(label.Calories, response.Vision!.ProductLabel!.Calories),
            () => Assert.Equal(label.Protein, response.Vision!.ProductLabel!.Protein),
            () => Assert.Equal(label.Fat, response.Vision!.ProductLabel!.Fat),
            () => Assert.Equal(label.Carbs, response.Vision!.ProductLabel!.Carbs),
            () => Assert.Null(response.Vision!.ProductLabel!.Fiber),
            () => Assert.Null(response.Vision!.ProductLabel!.Alcohol),
            () => Assert.Equal(label.Notes, response.Vision!.ProductLabel!.Notes));
    }
}
