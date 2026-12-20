using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;

public sealed record FacebookLoginHttpRequest(
    [Required, MaxLength(4096)] string Code,
    [Required, MaxLength(128)] string State,
    bool RememberMe = false) {
    public override string ToString() => nameof(FacebookLoginHttpRequest);
}
