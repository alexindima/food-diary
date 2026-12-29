using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

public static class AssistantFeature {
    public const string Key = "nutrition-assistant";

    // A single reply can span a change of audience. Do not cache this decision in the request scope.
    internal static async Task<bool> IsEnabledAsync(ISender sender, Guid userId, CancellationToken cancellationToken) {
        if (userId == Guid.Empty) {
            return false;
        }
        Result<IReadOnlySet<string>> enabled = await sender.Send(new GetEnabledFeaturesQuery(userId), cancellationToken);
        return enabled.IsSuccess && enabled.Value.Contains(Key);
    }
}
