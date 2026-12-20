using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;

public sealed record FacebookLinkHttpRequest(
    [Required, MaxLength(4096)] string Code,
    [Required, MaxLength(128)] string State) {
    public override string ToString() => nameof(FacebookLinkHttpRequest);
}
