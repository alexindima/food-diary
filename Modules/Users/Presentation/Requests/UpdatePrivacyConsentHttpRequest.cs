using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Users.Presentation.Requests;

public sealed record UpdatePrivacyConsentHttpRequest([Range(1, 4)] int Purpose, bool Granted, [Required, MaxLength(64)] string NoticeVersion);
