namespace FoodDiary.Modules.Users.Contracts.Common;

// A row being inserted or moved in the caller's transaction, before its coordinated save.
public sealed record StagedBodyMeasurement(Guid EntryId, DateOnly Day, double Value);
