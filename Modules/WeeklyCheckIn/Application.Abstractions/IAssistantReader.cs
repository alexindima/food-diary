using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public interface IAssistantReader {
    Task<string?> ReadConsentAsync(UserId owner, CancellationToken cancellationToken);
    Task<AssistantReadRow?> ReadAsync(UserId owner, CancellationToken cancellationToken);
}
