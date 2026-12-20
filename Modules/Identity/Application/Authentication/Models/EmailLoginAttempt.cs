namespace FoodDiary.Modules.Identity.Application.Authentication.Models;

// A rejected guess must commit the reduced attempt budget without issuing a session.
public sealed record EmailLoginAttempt(AuthenticationModel? Session) {
    public static EmailLoginAttempt Rejected { get; } = new(Session: null);
}
