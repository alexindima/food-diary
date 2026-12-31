using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;

public sealed record RequestEmailLoginCodeHttpRequest(
    [Required, MaxLength(320), EmailAddress] string Email,
    [MaxLength(16)] string? Language = null,
    bool ExistingAccountOnly = false) {
    public override string ToString() => nameof(RequestEmailLoginCodeHttpRequest);
}
