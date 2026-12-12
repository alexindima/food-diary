namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Keyed execution must preserve the handler's serializable isolation.</summary>
public interface ISerializableReplayableCommand : IReplayableCommand;
