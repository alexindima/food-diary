using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record RecommendationRecipientReadModel(
    DietologistInvitationId InvitationId,
    DietologistPermissionsReadModel Permissions);
