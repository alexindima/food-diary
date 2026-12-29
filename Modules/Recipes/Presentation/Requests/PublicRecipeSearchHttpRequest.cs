using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Recipes.Presentation.Requests;

public sealed record PublicRecipeSearchHttpRequest(
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPage, PresentationQueryLimits.MaximumPage)] int Page = 1,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumRecentItems)] int Limit = 20,
    [MaxLength(PresentationQueryLimits.MaximumSearchLength)] string? Search = null,
    [MaxLength(PresentationQueryLimits.MaximumCategoryLength)] string? Category = null,
    [OpenApiNumericRange(1)] int? MaxTotalTime = null,
    [Required, MaxLength(PresentationQueryLimits.MaximumSortLength), RegularExpression("^(newest|oldest|fastest|slowest|name|name_desc)$")] string SortBy = "newest",
    [MaxLength(PresentationQueryLimits.MaximumLocaleLength), RegularExpression("^(en|ru)$")] string? Language = null,
    [OpenApiNumericRange(0)] double? MaxCaloriesPerServing = null,
    [OpenApiNumericRange(0)] double? MinProteinPerServing = null,
    [OpenApiNumericRange(0)] double? RemainingCalories = null,
    [OpenApiNumericRange(0)] double? RemainingProtein = null,
    [OpenApiNumericRange(0)] double? RemainingFat = null,
    [OpenApiNumericRange(0)] double? RemainingCarbs = null,
    bool FavoritesOnly = false,
    bool SmartPortions = false,
    bool Snack = false,
    [OpenApiNumericRange(0)] double? SnackCalories = null);
