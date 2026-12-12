namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Invokes an external system outside command transactions. A lost response may follow a successful call.</summary>
public interface IExternalEffectRequest;
