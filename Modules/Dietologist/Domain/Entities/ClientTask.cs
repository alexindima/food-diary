using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Domain.Entities;

public sealed class ClientTask : Entity<ClientTaskId> {
    private const int TitleMaxLength = 200;
    private const int DetailsMaxLength = 2000;

    public UserId DietologistUserId { get; private set; }
    public UserId ClientUserId { get; private set; }
    // A legacy task with no unambiguous invitation remains visible in history only.
    public DietologistInvitationId? InvitationId { get; private set; }
    public RecommendationId? RecommendationId { get; private set; }
    public MealType? MealType { get; private set; }
    public DateOnly? MealDate { get; private set; }
    public bool RequiresPhoto { get; private set; }
    public MealId? LinkedMealId { get; private set; }
    public string Title { get; private set; } = string.Empty;
    public string? Details { get; private set; }
    public DateTime? DueAtUtc { get; private set; }
    public ClientTaskStatus Status { get; private set; }
    public DateTime? StatusChangedAtUtc { get; private set; }
    public DateTime? DueReminderSentAtUtc { get; private set; }

    private ClientTask() {
    }

    public static ClientTask Create(
        UserId dietologistUserId,
        UserId clientUserId,
        string title,
        string? details,
        DateTime? dueAtUtc,
        DietologistInvitationId? invitationId = null,
        RecommendationId? recommendationId = null,
        MealType? mealType = null,
        DateOnly? mealDate = null,
        bool requiresPhoto = false) {
        if (dietologistUserId == UserId.Empty) {
            throw new ArgumentException("Dietologist id is required.", nameof(dietologistUserId));
        }

        if (clientUserId == UserId.Empty) {
            throw new ArgumentException("Client id is required.", nameof(clientUserId));
        }
        if (invitationId == DietologistInvitationId.Empty) {
            throw new ArgumentException("An invitation id cannot be empty.", nameof(invitationId));
        }
        if (recommendationId is { } recommendation && (recommendation.Value == Guid.Empty || invitationId is null)) {
            throw new ArgumentException("A linked recommendation requires a valid id and invitation.", nameof(recommendationId));
        }

        if (mealType.HasValue != mealDate.HasValue || (requiresPhoto && !mealType.HasValue) ||
            (mealType is { } type && (!Enum.IsDefined(type) || dueAtUtc is null || invitationId is null))) {
            throw new ArgumentException("A meal task requires a meal type, local date, deadline and invitation.", nameof(mealType));
        }

        string normalizedTitle = NormalizeRequired(title, TitleMaxLength, nameof(title));
        string? normalizedDetails = NormalizeOptional(details, DetailsMaxLength, nameof(details));
        var task = new ClientTask {
            Id = ClientTaskId.New(),
            DietologistUserId = dietologistUserId,
            ClientUserId = clientUserId,
            InvitationId = invitationId,
            RecommendationId = recommendationId,
            MealType = mealType,
            MealDate = mealDate,
            RequiresPhoto = requiresPhoto,
            Title = normalizedTitle,
            Details = normalizedDetails,
            DueAtUtc = NormalizeOptionalUtc(dueAtUtc, nameof(dueAtUtc)),
            Status = ClientTaskStatus.Open,
        };
        task.SetCreated();
        return task;
    }

    public void Complete() => Complete(mealId: null);

    public void Complete(MealId? mealId) {
        if (mealId.HasValue != MealType.HasValue || mealId == MealId.Empty ||
            (Status == ClientTaskStatus.Completed && mealId != LinkedMealId)) {
            throw new InvalidOperationException("Completion must match the task's meal requirement and existing link.");
        }
        ChangeClientStatus(ClientTaskStatus.Completed);
        LinkedMealId = mealId;
    }

    public void Reopen() => ChangeClientStatus(ClientTaskStatus.Open);

    public void Cancel() {
        if (Status == ClientTaskStatus.Cancelled) {
            return;
        }
        if (Status != ClientTaskStatus.Open) {
            throw new InvalidOperationException("Only an open task can be cancelled.");
        }

        ChangeStatus(ClientTaskStatus.Cancelled);
    }

    public void MarkDueReminderSent(DateTime sentAtUtc) {
        if (DueReminderSentAtUtc is not null) {
            return;
        }

        DueReminderSentAtUtc = NormalizeRequiredUtc(sentAtUtc, nameof(sentAtUtc));
        SetModified();
    }

    private void ChangeClientStatus(ClientTaskStatus status) {
        if (Status == ClientTaskStatus.Cancelled) {
            throw new InvalidOperationException("A cancelled task cannot be changed by the client.");
        }

        if (Status == status) {
            return;
        }

        ChangeStatus(status);
    }

    private void ChangeStatus(ClientTaskStatus status) {
        // The transition timestamp is also the concurrency token. Keep it strictly increasing
        // at PostgreSQL's microsecond precision even when the clock stalls or moves backwards.
        DateTime now = DomainTime.UtcNow;
        DateTime changedAt = now.AddTicks(-(now.Ticks % TimeSpan.TicksPerMicrosecond));
        if (StatusChangedAtUtc is { } previous && changedAt <= previous) {
            changedAt = previous.AddMicroseconds(1);
        }

        Status = status;
        if (status != ClientTaskStatus.Completed) {
            LinkedMealId = null;
        }
        StatusChangedAtUtc = changedAt;
        SetModified(changedAt);
    }

    private static string NormalizeRequired(string value, int maxLength, string paramName) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException("Task title is required.", paramName);
        }

        string normalized = value.Trim();
        return normalized.Length > maxLength
            ? throw new ArgumentOutOfRangeException(paramName, maxLength, "Value is too long.")
            : normalized;
    }

    private static string? NormalizeOptional(string? value, int maxLength, string paramName) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string normalized = value.Trim();
        return normalized.Length > maxLength
            ? throw new ArgumentOutOfRangeException(paramName, maxLength, "Value is too long.")
            : normalized;
    }

    private static DateTime NormalizeRequiredUtc(DateTime value, string paramName) {
        return value.Kind == DateTimeKind.Unspecified
            ? throw new ArgumentOutOfRangeException(paramName, "UTC timestamp kind must be specified.")
            : value.ToUniversalTime();
    }

    private static DateTime? NormalizeOptionalUtc(DateTime? value, string paramName) {
        return value.HasValue ? NormalizeRequiredUtc(value.Value, paramName) : null;
    }
}
