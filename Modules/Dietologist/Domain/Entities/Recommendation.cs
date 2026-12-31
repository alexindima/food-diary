using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Events;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Domain.Entities;

public sealed class Recommendation : AggregateRoot<RecommendationId> {
    private const int TextMaxLength = 2000;

    public UserId DietologistUserId { get; private set; }
    public UserId ClientUserId { get; private set; }
    public DietologistInvitationId? InvitationId { get; private set; }
    public RecommendationCommentId? LastReadReplyId { get; private set; }
    public RecommendationCommentId? LastReadClientReplyId { get; private set; }
    public MealId? LinkedMealId { get; private set; }
    public string Text { get; private set; } = string.Empty;
    public bool IsRead { get; private set; }
    public DateTime? ReadAtUtc { get; private set; }

    private Recommendation() {
    }

    public static Recommendation Create(
        UserId dietologistUserId,
        UserId clientUserId,
        string text,
        DietologistInvitationId? invitationId = null,
        MealId? linkedMealId = null) {
        EnsureUserId(dietologistUserId, nameof(dietologistUserId));
        EnsureUserId(clientUserId, nameof(clientUserId));
        if (linkedMealId.HasValue && (linkedMealId == MealId.Empty || !invitationId.HasValue)) {
            throw new ArgumentException("A meal link requires a meal and a relationship.", nameof(linkedMealId));
        }

        string normalizedText = NormalizeText(text);
        var recommendation = new Recommendation {
            Id = RecommendationId.New(),
            DietologistUserId = dietologistUserId,
            ClientUserId = clientUserId,
            InvitationId = invitationId,
            LinkedMealId = linkedMealId,
            Text = normalizedText,
            IsRead = false,
        };
        recommendation.SetCreated();
        recommendation.RaiseDomainEvent(new RecommendationCreatedDomainEvent(
            recommendation.Id,
            dietologistUserId,
            clientUserId));
        return recommendation;
    }

    public void MarkAsRead(RecommendationCommentId? lastReadReplyId = null) {
        if (IsRead && (lastReadReplyId is null || lastReadReplyId == LastReadReplyId)) {
            return;
        }

        IsRead = true;
        ReadAtUtc ??= DomainTime.UtcNow;
        LastReadReplyId = lastReadReplyId ?? LastReadReplyId;
        SetModified();
    }

    public void MarkClientReplyAsRead(RecommendationCommentId replyId) {
        if (replyId == RecommendationCommentId.Empty) {
            throw new ArgumentException("A client reply is required.", nameof(replyId));
        }
        if (LastReadClientReplyId == replyId) {
            return;
        }

        LastReadClientReplyId = replyId;
        SetModified();
    }

    private static string NormalizeText(string value) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException("Recommendation text is required.", nameof(value));
        }

        string normalized = value.Trim();
        return normalized.Length > TextMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Recommendation text must be at most {TextMaxLength} characters.")
            : normalized;
    }

    private static void EnsureUserId(UserId userId, string paramName) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId is required.", paramName);
        }
    }
}
