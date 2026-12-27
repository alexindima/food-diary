using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Export.Application.Abstractions.Common;

public interface ICycleExportCodeDelivery : IWriteCapability {
    Task<bool> SendAsync(
        string channel,
        string destination,
        string? language,
        string code,
        DateOnly dateFrom,
        DateOnly dateTo,
        CancellationToken cancellationToken);
}
