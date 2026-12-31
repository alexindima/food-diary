using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Common;

internal static class ClientTaskMapping {
    public static ClientTaskModel ToModel(this ClientTask task, DateTime utcNow, bool canViewMeals, TimeZoneInfo? clientZone = null) =>
        new(
            task.Id.Value,
            task.DietologistUserId.Value,
            task.ClientUserId.Value,
            task.Title,
            task.Details,
            task.DueAtUtc,
            task.Status,
            IsOverdue(task.DueAtUtc, task.Status, utcNow),
            task.CreatedOnUtc,
            task.StatusChangedAtUtc,
            task.RecommendationId?.Value,
            task.InvitationId.HasValue && task.Status != ClientTaskStatus.Cancelled,
            MealType: task.MealType?.ToString(),
            RequiresPhoto: task.RequiresPhoto,
            MealDate: task.MealDate,
            LinkedMealId: task.LinkedMealId?.Value,
            CanViewMeals: canViewMeals,
            DueDate: clientZone is not null && task.DueAtUtc is { } due ? LocalCalendar.DateAt(due, clientZone) : null,
            CreatedDate: clientZone is not null ? LocalCalendar.DateAt(task.CreatedOnUtc, clientZone) : null,
            StatusChangedDate: clientZone is not null && task.StatusChangedAtUtc is { } changed ? LocalCalendar.DateAt(changed, clientZone) : null);

    public static ClientTaskModel ToModel(this ClientTaskReadModel task, DateTime utcNow, bool forDietologist = false) =>
        new(
            task.Id,
            task.DietologistUserId,
            task.ClientUserId,
            task.Title,
            task.Details,
            task.DueAtUtc,
            task.Status,
            task.CanChangeStatus && IsOverdue(task.DueAtUtc, task.Status, utcNow),
            task.CreatedAtUtc,
            task.StatusChangedAtUtc,
            task.RecommendationId,
            task.CanChangeStatus && (!forDietologist || task.Status == ClientTaskStatus.Open),
            task.DietologistFirstName,
            task.DietologistLastName,
            task.MealType,
            task.RequiresPhoto,
            task.MealDate,
            task.LinkedMealId,
            task.CanViewMeals,
            task.LinkedMealDate,
            task.DueDate,
            task.CreatedDate,
            task.StatusChangedDate);

    private static bool IsOverdue(DateTime? dueAtUtc, ClientTaskStatus status, DateTime utcNow) =>
        dueAtUtc < utcNow && status == ClientTaskStatus.Open;
}
