using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Fasting.Contracts.Queries.ReadRecentCompletedFasts;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Domain.Enums;

namespace FoodDiary.Modules.Fasting.Application.Queries.ReadRecentCompletedFasts;

public sealed class ReadRecentCompletedFastsQueryHandler(IFastingOccurrenceReadModelRepository occurrences)
    : IQueryHandler<ReadRecentCompletedFastsQuery, IReadOnlyList<CompletedFastModel>> {
    private const int PreviewLimit = 3;

    public async Task<IReadOnlyList<CompletedFastModel>> Handle(ReadRecentCompletedFastsQuery request, CancellationToken cancellationToken) {
        (IReadOnlyList<FastingOccurrenceReadModel> items, _) = await occurrences.GetPagedByUserReadModelsAsync(
            request.UserId, 1, PreviewLimit, request.FromUtc, request.ToUtc, FastingOccurrenceStatus.Completed, cancellationToken);
        return [.. items.Where(item => item.EndedAtUtc.HasValue)
            .Select(item => new CompletedFastModel(item.StartedAtUtc, item.EndedAtUtc!.Value))];
    }
}
