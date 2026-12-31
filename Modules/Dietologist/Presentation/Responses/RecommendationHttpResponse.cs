namespace FoodDiary.Modules.Dietologist.Presentation.Responses;

public sealed record RecommendationHttpResponse(
    Guid Id,
    Guid DietologistUserId,
    string? DietologistFirstName,
    string? DietologistLastName,
    string Text,
    bool IsRead,
    DateTime CreatedAtUtc,
    DateTime? ReadAtUtc,
    bool CanComment = false,
    bool HasUnreadReplies = false,
    int CommentCount = 0,
    string? LastCommentText = null,
    DateTime? LastCommentAtUtc = null,
    Guid? LastCommentAuthorUserId = null,
    Guid? LastCommentId = null,
    string? LastClientReplyText = null,
    DateTime? LastClientReplyAtUtc = null,
    Guid? LinkedMealId = null,
    DateOnly? LinkedMealDate = null);
