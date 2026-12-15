namespace FoodDiary.Modules.Users.Contracts.Commands.CleanupDeletedUsers;

public sealed record UserCleanupResult(int Deleted, int Skipped, int Failed) {
    public int Examined => checked(Deleted + Skipped + Failed);
}
