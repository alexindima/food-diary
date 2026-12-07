using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record AdminDiaryFeedbackConfirmHttpRequest(
    [Required, StringLength(64, MinimumLength = 64)] string ConfirmationToken);
