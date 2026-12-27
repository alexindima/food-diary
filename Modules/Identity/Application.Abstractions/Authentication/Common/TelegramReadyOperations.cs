namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;

public sealed record TelegramReadyOperations(IReadOnlyList<TelegramOperationId> Ids, bool IsIdle);
