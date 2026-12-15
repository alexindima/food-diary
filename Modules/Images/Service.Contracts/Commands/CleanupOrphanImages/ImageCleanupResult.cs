namespace FoodDiary.Modules.Images.Service.Contracts.Commands.CleanupOrphanImages;

public sealed record ImageCleanupResult(int Deleted, int Skipped, int Failed);
