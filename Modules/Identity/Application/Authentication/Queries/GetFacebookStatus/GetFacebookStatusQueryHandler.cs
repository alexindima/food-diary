using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookStatus;

public sealed class GetFacebookStatusQueryHandler(IFacebookAuthProvider provider, IUserAccessTokenSecurityReader users)
    : IQueryHandler<GetFacebookStatusQuery, Result<FacebookStatusModel>> {
    public async Task<Result<FacebookStatusModel>> Handle(GetFacebookStatusQuery query, CancellationToken cancellationToken) {
        bool enabled = provider.IsEnabled;
        bool linked = enabled && await users.HasFacebookIdentityAsync(query.UserId, cancellationToken);
        return Result.Success(new FacebookStatusModel(enabled, linked));
    }
}
