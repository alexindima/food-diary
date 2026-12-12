namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

/// <summary>Owns explicit commits, potentially per item. A failure can leave earlier items committed.</summary>
public interface IIndependentlyCommittedRequest;
