using FoodDiary.Modules.Admin.Application.Commands.SetAdminTester;
using FoodDiary.Modules.Admin.Application.Commands.SetFeatureMode;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminFeatures;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminTester;
using FoodDiary.Modules.Admin.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Admin.Presentation.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

public static class FeatureHttpMappings {
    public static GetEnabledFeaturesQuery ToEnabledFeaturesQuery(this Guid userId) => new(userId);

    public static GetAdminFeaturesQuery ToAdminFeaturesQuery(this Guid actorUserId) => new(actorUserId);

    public static GetAdminTesterQuery ToAdminTesterQuery(this Guid id) => new(id);

    public static SetAdminTesterCommand ToCommand(this AdminTesterHttpRequest request, Guid actorUserId, Guid id) =>
        new(actorUserId, id, request.IsTester);

    public static SetFeatureModeCommand ToCommand(this AdminFeatureModeHttpRequest request, Guid actorUserId, string key) =>
        new(actorUserId, key, request.Mode);

    public static AdminFeatureHttpResponse ToHttpResponse(this AdminFeatureModel feature) => new(
        feature.Definition.Key, feature.Definition.NameEn, feature.Definition.NameRu, feature.Definition.DescriptionEn,
        feature.Definition.DescriptionRu, feature.Mode, feature.ReadyForRemoval);

    public static AdminTesterHttpResponse ToTesterResponse(this bool isTester) => new(isTester);

    public static EnabledFeaturesHttpResponse ToHttpResponse(this IReadOnlySet<string> enabled) => new([.. enabled.Order(StringComparer.Ordinal)]);
}
