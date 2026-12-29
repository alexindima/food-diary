using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public interface IAssistantStore : IWriteCapability {
    Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken);
    Task<AssistantConversation?> LoadAsync(UserId owner, CancellationToken cancellationToken);
    Task<AssistantReceipt?> FindAsync(UserId owner, Guid operationId, CancellationToken cancellationToken);
    void Add(AssistantConversation conversation);
    void Add(AssistantReceipt receipt);
}
