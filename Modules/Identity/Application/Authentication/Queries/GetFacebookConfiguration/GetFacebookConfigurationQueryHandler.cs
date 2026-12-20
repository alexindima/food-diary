using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

namespace FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookConfiguration;

public sealed class GetFacebookConfigurationQueryHandler(IFacebookAuthProvider provider)
    : IQueryHandler<GetFacebookConfigurationQuery, Result<bool>> {
    public Task<Result<bool>> Handle(GetFacebookConfigurationQuery query, CancellationToken cancellationToken) =>
        Task.FromResult(Result.Success(provider.IsEnabled));
}
