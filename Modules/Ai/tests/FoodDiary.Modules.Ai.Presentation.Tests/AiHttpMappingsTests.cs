using FoodDiary.Modules.Ai.Application.Abstractions.Models;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Commands.AnalyzeFoodImage;
using FoodDiary.Modules.Ai.Application.Commands.CalculateFoodNutrition;
using FoodDiary.Modules.Ai.Application.Commands.ParseFoodText;
using FoodDiary.Modules.Ai.Application.Queries.GetUserAiUsageSummary;
using FoodDiary.Modules.Ai.Presentation.Mappings;
using FoodDiary.Modules.Ai.Presentation.Models;
using FoodDiary.Modules.Ai.Presentation.Requests;
using FoodDiary.Modules.Ai.Presentation.Responses;

namespace FoodDiary.Modules.Ai.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class AiHttpMappingsTests {
    private const string RequestId = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

    [Fact]
    public void UserId_ToUsageQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetUserAiUsageSummaryQuery query = userId.ToUsageQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void FoodVisionHttpRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var imageAssetId = Guid.NewGuid();
        var request = new FoodVisionHttpRequest(imageAssetId, "Dinner plate");

        AnalyzeFoodImageCommand command = request.ToCommand(userId, RequestId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(imageAssetId, command.ImageAssetId),
            () => Assert.Equal("Dinner plate", command.Description),
            () => Assert.Equal(RequestId, command.RequestId));
    }

    [Fact]
    public void FoodTextHttpRequest_ToCommand_MapsText() {
        var userId = Guid.NewGuid();
        var request = new FoodTextHttpRequest("two eggs and toast");

        ParseFoodTextCommand command = request.ToCommand(userId, RequestId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(request.Text, command.Text);
        Assert.Equal(RequestId, command.RequestId);
    }

    [Fact]
    public void FoodNutritionHttpRequest_ToCommand_MapsNestedItems() {
        var userId = Guid.NewGuid();
        var request = new FoodNutritionHttpRequest([
            new FoodVisionItemHttpModel("egg", "ÑÐ¹Ñ†Ð¾", 2, "pcs", 0.95m),
        ]);

        CalculateFoodNutritionCommand command = request.ToCommand(userId, RequestId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(RequestId, command.RequestId);
        FoodVisionItemModel item = Assert.Single(command.Items);
        Assert.Multiple(
            () => Assert.Equal("egg", item.NameEn),
            () => Assert.Equal("ÑÐ¹Ñ†Ð¾", item.NameLocal),
            () => Assert.Equal(2, item.Amount),
            () => Assert.Equal("pcs", item.Unit),
            () => Assert.Equal(0.95m, item.Confidence));
    }

    [Fact]
    public void FoodVisionModel_ToHttpResponse_MapsNestedItems() {
        var model = new FoodVisionModel(
            Items: [new FoodVisionItemModel("egg", "ÑÐ¹Ñ†Ð¾", 2, "pcs", 0.95m)],
            Notes: "looks cooked");

        FoodVisionHttpResponse response = model.ToHttpResponse();

        Assert.Equal("looks cooked", response.Notes);
        FoodVisionItemHttpModel item = Assert.Single(response.Items);
        Assert.Multiple(
            () => Assert.Equal("egg", item.NameEn),
            () => Assert.Equal("ÑÐ¹Ñ†Ð¾", item.NameLocal),
            () => Assert.Equal(2, item.Amount),
            () => Assert.Equal("pcs", item.Unit),
            () => Assert.Equal(0.95m, item.Confidence));
    }

    [Fact]
    public void RecognizedMeal_MapsQuestionsAndCoordinatesAndKeepsMismatchedNutritionRetryable() {
        var oil = new FoodNutritionItemModel("Oil", 5, "g", 45, 0, 5, 0, 0, 0);
        var option = new FoodClarificationOptionModel("add", "С маслом", "Oil", "Масло", 5, "g", oil);
        var vision = new FoodVisionModel([new FoodVisionItemModel("Egg", "Яйцо", 1, "pcs", 0.85m, 0.2m, 0.8m, 0.9m)],
            Clarifications: [new FoodClarificationModel(0, "Было ли масло?", [option])]);
        var job = new FoodRecognitionJobModel(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "image", Description: null,
            "Succeeded", DateTime.UtcNow, DateTime.UtcNow, vision, new FoodNutritionModel(45, 0, 5, 0, 0, 0, [oil]));

        FoodRecognitionJobHttpResponse response = job.ToHttpResponse();

        Assert.Null(response.Nutrition);
        Assert.Equal("Ai.InvalidResponse", response.NutritionErrorCode);
        FoodVisionItemHttpModel item = Assert.Single(response.Vision!.Items);
        Assert.Equal(0.2m, item.CenterX);
        Assert.Equal(0.8m, item.CenterY);
        FoodClarificationHttpResponse question = Assert.Single(response.Vision.Clarifications!);
        Assert.Equal("Было ли масло?", question.Question);
        Assert.Equal(0, question.ItemIndex);
        FoodClarificationOptionHttpResponse choice = Assert.Single(question.Options);
        Assert.Equal("add", choice.Action);
        Assert.Equal("С маслом", choice.Label);
        Assert.Equal("Масло", choice.NameLocal);
        Assert.Equal(45m, choice.Nutrition!.Calories);
        Assert.Equal(5m, choice.Nutrition.Amount);
        Assert.Equal("g", choice.Nutrition.Unit);
    }

    [Fact]
    public void FoodNutritionModel_ToHttpResponse_MapsTotalsAndNestedItems() {
        var model = new FoodNutritionModel(
            Calories: 300,
            Protein: 20,
            Fat: 10,
            Carbs: 30,
            Fiber: 5,
            Alcohol: 0,
            Items: [new FoodNutritionItemModel("egg", 2, "pcs", 160, 12, 10, 1, 0, 0)],
            Notes: "manual check");

        FoodNutritionHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(300, response.Calories),
            () => Assert.Equal(20, response.Protein),
            () => Assert.Equal(10, response.Fat),
            () => Assert.Equal(30, response.Carbs),
            () => Assert.Equal(5, response.Fiber),
            () => Assert.Equal(0, response.Alcohol),
            () => Assert.Equal("manual check", response.Notes));
        FoodNutritionItemHttpResponse item = Assert.Single(response.Items);
        Assert.Multiple(
            () => Assert.Equal("egg", item.Name),
            () => Assert.Equal(160, item.Calories),
            () => Assert.Equal(12, item.Protein));
    }

    [Fact]
    public void UserAiUsageModel_ToHttpResponse_MapsAllFields() {
        DateTime resetAt = DateTime.UtcNow.AddHours(1);
        var model = new UserAiUsageModel(
            InputLimit: 1000,
            OutputLimit: 2000,
            InputUsed: 100,
            OutputUsed: 200,
            ResetAtUtc: resetAt,
            InputReserved: 50,
            OutputReserved: 400,
            InputEstimated: 120,
            OutputEstimated: 1600);

        UserAiUsageHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(1000, response.InputLimit),
            () => Assert.Equal(2000, response.OutputLimit),
            () => Assert.Equal(100, response.InputUsed),
            () => Assert.Equal(200, response.OutputUsed),
            () => Assert.Equal(50, response.InputReserved),
            () => Assert.Equal(400, response.OutputReserved),
            () => Assert.Equal(120, response.InputEstimated),
            () => Assert.Equal(1600, response.OutputEstimated),
            () => Assert.Equal(730, response.InputRemaining),
            () => Assert.Equal(0, response.OutputRemaining),
            () => Assert.Equal(resetAt, response.ResetAtUtc));
    }
}
