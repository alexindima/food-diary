using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Results;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Filters;

internal sealed class FeatureAuthorizationHandler(ISender sender) : AuthorizationHandler<RequireFeatureAttribute> {
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context, RequireFeatureAttribute requirement) {
        if (context.User.Identity?.IsAuthenticated == true && context.User.GetUserGuid() is Guid userId) {
            CancellationToken cancellationToken = context.Resource is HttpContext http ? http.RequestAborted : CancellationToken.None;
            Result<IReadOnlySet<string>> enabled = await sender.Send(new GetEnabledFeaturesQuery(userId), cancellationToken);
            if (enabled.IsSuccess && enabled.Value.Contains(requirement.Key)) {
                context.Succeed(requirement);
            }
        }
    }
}
