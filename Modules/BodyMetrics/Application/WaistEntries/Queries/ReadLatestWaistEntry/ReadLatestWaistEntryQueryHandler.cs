using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Mappings;
using FoodDiary.Modules.BodyMetrics.Application.Abstractions.WaistEntries.Common;
using FoodDiary.Modules.BodyMetrics.Application.Abstractions.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadLatestWaistEntry;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Queries.ReadLatestWaistEntry;

public sealed class ReadLatestWaistEntryQueryHandler(IWaistEntryReadModelRepository repository, IUserLocalDayReader calendar)
    : IRequestHandler<ReadLatestWaistEntryQuery, WaistEntryModel?> {
    public async Task<WaistEntryModel?> Handle(ReadLatestWaistEntryQuery request, CancellationToken cancellationToken) {
        DateOnly today = await calendar.GetCurrentDayAsync(request.UserId, cancellationToken);
        IReadOnlyList<WaistEntryReadModel> entries = await repository.GetEntryReadModelsAsync(
            request.UserId, dateFrom: null, dateTo: today.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc),
            limit: 1, descending: true, cancellationToken);
        return entries.Count > 0 ? entries[0].ToModel() : null;
    }
}
