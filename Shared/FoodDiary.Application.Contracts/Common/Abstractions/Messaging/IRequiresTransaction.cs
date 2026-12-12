namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Nested request requiring a live caller transaction. The port must verify enlistment before SQL.</summary>
public interface IRequiresTransaction;
