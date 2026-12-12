using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>With a key the outer executor owns the transaction and receipt. Without one the original command policy applies.</summary>
public interface IReplayableCommand : ITransactionalCommand {
    AtomicOperation? Operation { get; }
}
