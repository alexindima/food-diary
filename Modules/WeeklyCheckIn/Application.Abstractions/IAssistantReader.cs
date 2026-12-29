using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public interface IAssistantReader {
    Task<AssistantReadRow?> ReadAsync(UserId owner, CancellationToken cancellationToken);
}
