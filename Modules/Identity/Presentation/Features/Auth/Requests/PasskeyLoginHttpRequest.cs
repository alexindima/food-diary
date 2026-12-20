using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;

public sealed record PasskeyLoginHttpRequest(
    [Required, MaxLength(4096)] string State,
    [Required, MaxLength(32768)] string CredentialJson,
    bool RememberMe = false,
    Guid? ExpectedUserId = null);
