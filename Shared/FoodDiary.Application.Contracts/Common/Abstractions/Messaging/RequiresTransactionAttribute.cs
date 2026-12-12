namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>The port issues an immediate operation that must join the caller's live transaction.</summary>
[AttributeUsage(AttributeTargets.Method, Inherited = false)]
public sealed class RequiresTransactionAttribute : Attribute;
