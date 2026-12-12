namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Stages changes for the caller's save. No immediate writes or independent commits.</summary>
public interface IStagedCommand;
