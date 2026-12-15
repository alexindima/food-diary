namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Always protect read dependencies through commit, even without an operation key.</summary>
public interface ISerializableAtomicCommand : IAtomicCommand;
