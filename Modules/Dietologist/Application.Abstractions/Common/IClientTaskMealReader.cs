using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IClientTaskMealReader {
    Task<ClientTaskMealReadModel?> FindAsync(UserId clientId, Guid mealId, CancellationToken cancellationToken);
}
