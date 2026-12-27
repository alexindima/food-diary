using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Queries.SearchRecommendationTemplates;

namespace FoodDiary.Modules.Dietologist.Presentation;

public static class DietologistRequestLimits {
    public const int MaximumTemplateSearchLength = SearchRecommendationTemplatesQueryValidator.MaximumSearchLength;
    public const int MaximumSignalIdLength = SetAttentionSignalStateCommandValidator.MaximumSignalIdLength;
}
