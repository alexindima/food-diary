using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

// A metered response can be billable even when its output fails business validation.
public sealed record OpenAiFoodClientResponse<T>(Result<T> Output, string Operation, string Model, AiTokenUsage? Usage) {
    public OpenAiFoodClientResponse(T value, string operation, string model, AiTokenUsage? usage)
        : this(Result.Success(value), operation, model, usage) {
    }
}
