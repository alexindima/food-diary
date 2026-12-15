namespace FoodDiary.Modules.Users.Application.Abstractions.Models;

public sealed record UserCleanupBatch(int RemovedCount, int SkippedCount, int FailedCount, UserCleanupCursor? LastExamined);
