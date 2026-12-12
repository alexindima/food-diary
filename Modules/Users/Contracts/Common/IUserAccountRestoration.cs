using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserAccountRestoration {
    [RequiresTransaction]
    Task<Result<UserAuthenticationPrincipalModel>> RestoreAccountAsync(
        string email,
        string password,
        DateTime restoredAtUtc,
        CancellationToken cancellationToken = default);
}
