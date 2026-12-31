using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record RecommendationParticipantsReadModel(
    UserId ClientUserId, UserId DietologistUserId, DietologistInvitationId? InvitationId = null);
