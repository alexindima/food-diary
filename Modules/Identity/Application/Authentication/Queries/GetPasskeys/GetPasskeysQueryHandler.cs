using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Queries.GetPasskeys;

public sealed class GetPasskeysQueryHandler(IPasskeyReadStore store)
    : IQueryHandler<GetPasskeysQuery, Result<IReadOnlyList<PasskeyModel>>> {
    public async Task<Result<IReadOnlyList<PasskeyModel>>> Handle(GetPasskeysQuery query, CancellationToken cancellationToken) {
        IReadOnlyList<StoredPasskey> keys = await store.ListAsync(query.UserId, cancellationToken);
        return Result.Success<IReadOnlyList<PasskeyModel>>([.. keys.Select(static key =>
            new PasskeyModel(key.Id, key.Name, key.CreatedAtUtc, key.LastUsedAtUtc))]);
    }
}
