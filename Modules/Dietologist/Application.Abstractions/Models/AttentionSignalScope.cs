using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record AttentionSignalScope(UserId UserId, bool Diary, bool Calories, bool Weight);
