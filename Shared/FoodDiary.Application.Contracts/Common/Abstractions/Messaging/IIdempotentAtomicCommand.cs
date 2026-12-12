namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Always atomic, including when the caller supplied no operation key.</summary>
public interface IIdempotentAtomicCommand : IAtomicCommand, IReplayableCommand;
