using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public interface IGoogleCodeExchange {
    Task<Result<GoogleIdentityPayload>> ExchangeAsync(string code, string origin, CancellationToken cancellationToken);
}
