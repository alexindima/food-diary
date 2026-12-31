using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Fasting.Contracts.Queries.ReadRecentCompletedFasts;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;

namespace FoodDiary.Modules.Fasting.Application.Queries.ReadRecentCompletedFasts;

public sealed class ReadRecentCompletedFastsQueryHandler(IFastingOccurrenceReadModelRepository occurrences)
    : IQueryHandler<ReadRecentCompletedFastsQuery, IReadOnlyList<CompletedFastModel>> {
    private const int PreviewLimit = 3;

    public async Task<IReadOnlyList<CompletedFastModel>> Handle(ReadRecentCompletedFastsQuery request, CancellationToken cancellationToken) {
        IReadOnlyList<CompletedFastReadModel> items = await occurrences.GetRecentCompletedFastsAsync(
            request.UserId, request.FromUtc, request.ToUtc, PreviewLimit, cancellationToken);
        return [.. items.Select(item => new CompletedFastModel(item.StartedAtUtc, item.EndedAtUtc))];
    }
}
