using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;

public sealed record EmailCodeLoginHttpRequest(
    [Required, MaxLength(320), EmailAddress] string Email,
    [Required, MaxLength(6), RegularExpression("^[0-9]{6}$")] string Code,
    bool RememberMe = false,
    Guid? ExpectedUserId = null,
    bool ExistingAccountOnly = false) {
    public override string ToString() => nameof(EmailCodeLoginHttpRequest);
}
