using FoodDiary.Modules.Dietologist.Contracts.Models;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record ClientOverviewReadModel(
    Guid InvitationId,
    DietologistPermissionsReadModel Permissions,
    string? TimeZoneId,
    int OpenTaskCount,
    int CompletedTaskCount);
