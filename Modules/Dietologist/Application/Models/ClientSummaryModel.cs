namespace FoodDiary.Modules.Dietologist.Application.Models;

public sealed record ClientSummaryModel(
    Guid UserId,
    string? Email,
    string? FirstName,
    string? LastName,
    string? ProfileImage,
    DateTime? BirthDate,
    string? Gender,
    double? HeightCm,
    string? ActivityLevel,
    DietologistPermissionsModel Permissions,
    DateTime AcceptedAtUtc,
    Guid InvitationId) {
    public IReadOnlyList<ClientTaskModel> TaskPreview { get; init; } = [];
    public RecommendationModel? LatestReply { get; init; }
    public bool HasOverdueTasks => TaskPreview.Any(task => task.IsOverdue);
}
