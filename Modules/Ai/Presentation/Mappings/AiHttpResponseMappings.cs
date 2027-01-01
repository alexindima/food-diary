using FoodDiary.Modules.Ai.Application.Abstractions.Models;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Presentation.Models;
using FoodDiary.Modules.Ai.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;

namespace FoodDiary.Modules.Ai.Presentation.Mappings;

public static class AiHttpResponseMappings {
    extension(FoodVisionModel model) {
        public FoodVisionHttpResponse ToHttpResponse() {
            return new FoodVisionHttpResponse(
                model.Items.ToHttpResponseList(ToHttpModel),
                model.Notes,
                model.ProductLabel is { } label ? new ProductLabelHttpResponse(label.Name, label.Brand, label.BaseAmount, label.BaseUnit,
                    label.Calories, label.Protein, label.Fat, label.Carbs, label.Fiber, label.Alcohol, label.Notes) : null,
                model.Clarifications?.ToHttpResponseList(ToHttpResponse)
            );
        }
    }

    extension(FoodClarificationModel model) {
        private FoodClarificationHttpResponse ToHttpResponse() =>
            new(model.ItemIndex, model.Question, model.Options.ToHttpResponseList(ToHttpResponse));
    }

    extension(FoodClarificationOptionModel model) {
        private FoodClarificationOptionHttpResponse ToHttpResponse() =>
            new(model.Action, model.Label, model.NameEn, model.NameLocal, model.Amount, model.Unit,
                model.Nutrition?.ToHttpResponse());
    }

    extension(FoodNutritionModel model) {
        public FoodNutritionHttpResponse ToHttpResponse() {
            return new FoodNutritionHttpResponse(
                model.Calories,
                model.Protein,
                model.Fat,
                model.Carbs,
                model.Fiber,
                model.Alcohol,
                model.Items.ToHttpResponseList(ToHttpResponse),
                model.Notes
            );
        }
    }

    extension(UserAiUsageModel model) {
        public UserAiUsageHttpResponse ToHttpResponse() {
            return new UserAiUsageHttpResponse(
                model.InputLimit,
                model.OutputLimit,
                model.InputUsed,
                model.OutputUsed,
                model.ResetAtUtc,
                model.InputReserved,
                model.OutputReserved,
                model.InputEstimated,
                model.OutputEstimated,
                model.InputRemaining,
                model.OutputRemaining);
        }
    }

    extension(FoodVisionItemModel model) {
        private FoodVisionItemHttpModel ToHttpModel() {
            return new FoodVisionItemHttpModel(
                model.NameEn,
                model.NameLocal,
                model.Amount,
                model.Unit,
                model.Confidence,
                model.CenterX,
                model.CenterY,
                model.LocationConfidence
            );
        }
    }

    extension(FoodNutritionItemModel model) {
        private FoodNutritionItemHttpResponse ToHttpResponse() {
            return new FoodNutritionItemHttpResponse(
                model.Name,
                model.Amount,
                model.Unit,
                model.Calories,
                model.Protein,
                model.Fat,
                model.Carbs,
                model.Fiber,
                model.Alcohol
            );
        }
    }
}
