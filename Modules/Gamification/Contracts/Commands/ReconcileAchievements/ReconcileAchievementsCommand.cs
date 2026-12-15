using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
namespace FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;

// Returns the next local meal day boundary in UTC, if a prelogged day still needs evaluation.
public sealed record ReconcileAchievementsCommand(UserId UserId, DateTime OccurredAtUtc) : IRequest<DateTime?>, IIndependentlyCommittedRequest;
