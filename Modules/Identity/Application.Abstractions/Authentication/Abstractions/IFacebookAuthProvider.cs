using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public interface IFacebookAuthProvider {
    bool IsEnabled { get; }
    string GetAuthorizationUrl(string state);
    Task<Result<FacebookIdentityPayload>> ExchangeAsync(string code, CancellationToken cancellationToken);
}
