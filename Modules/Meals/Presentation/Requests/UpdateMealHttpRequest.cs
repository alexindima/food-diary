using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record UpdateMealHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime Date,
    string? MealType,
    string? Comment,
    string? ImageUrl,
    Guid? ImageAssetId,
    IReadOnlyList<MealItemHttpRequest>? Items,
    IReadOnlyList<MealAiSessionHttpRequest>? AiSessions = null,
    bool IsNutritionAutoCalculated = true,
    double? ManualCalories = null,
    double? ManualProteins = null,
    double? ManualFats = null,
    double? ManualCarbs = null,
    double? ManualFiber = null,
    double? ManualAlcohol = null,
    int PreMealSatietyLevel = 0,
    int PostMealSatietyLevel = 0) {
    // JSON must distinguish an omitted field from an intentional reset to null or zero.
    [JsonConstructor]
    public UpdateMealHttpRequest() : this(Date: default, MealType: null, Comment: null, ImageUrl: null, ImageAssetId: null, Items: null) {
    }

    public string? MealType {
        get;
        init {
            field = value;
            MealTypeSpecified = true;
        }
    } = MealType;

    [JsonIgnore]
    public bool MealTypeSpecified { get; private init; } = MealType is not null;

    public string? Comment {
        get;
        init {
            field = value;
            CommentSpecified = true;
        }
    } = Comment;

    [JsonIgnore]
    public bool CommentSpecified { get; private init; } = Comment is not null;

    public string? ImageUrl {
        get;
        init {
            field = value;
            ImageSpecified = true;
        }
    } = ImageUrl;

    public Guid? ImageAssetId {
        get;
        init {
            field = value;
            ImageSpecified = true;
        }
    } = ImageAssetId;

    [JsonIgnore]
    public bool ImageSpecified { get; private init; } = ImageUrl is not null || ImageAssetId.HasValue;

    public int PreMealSatietyLevel {
        get;
        init {
            field = value;
            PreMealSatietyLevelSpecified = true;
        }
    } = PreMealSatietyLevel;

    [JsonIgnore]
    public bool PreMealSatietyLevelSpecified { get; private init; } = PreMealSatietyLevel != 0;

    public int PostMealSatietyLevel {
        get;
        init {
            field = value;
            PostMealSatietyLevelSpecified = true;
        }
    } = PostMealSatietyLevel;

    [JsonIgnore]
    public bool PostMealSatietyLevelSpecified { get; private init; } = PostMealSatietyLevel != 0;

    public bool IsNutritionAutoCalculated {
        get;
        init {
            field = value;
            IsNutritionAutoCalculatedSpecified = true;
        }
    } = IsNutritionAutoCalculated;

    [JsonIgnore]
    public bool IsNutritionAutoCalculatedSpecified { get; private init; } = !IsNutritionAutoCalculated;
}
