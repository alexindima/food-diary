using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;

public sealed record PasskeyRegistrationHttpRequest(
    [Required, MaxLength(24576)] string State,
    [Required, MaxLength(32768)] string CredentialJson,
    [Required, MaxLength(100)] string Name);
