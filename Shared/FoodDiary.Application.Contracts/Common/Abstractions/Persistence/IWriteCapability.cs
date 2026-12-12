namespace FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

/// <summary>Marks a mutation port even when its result is just a projection. Query handlers must use a read port.</summary>
public interface IWriteCapability;
