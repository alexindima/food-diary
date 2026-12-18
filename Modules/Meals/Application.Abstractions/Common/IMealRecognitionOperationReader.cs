namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealRecognitionOperationReader {
    Task<bool> ExistsAsync(Guid operationId, CancellationToken cancellationToken);
}
