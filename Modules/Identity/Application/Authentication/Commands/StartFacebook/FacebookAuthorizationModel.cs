namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.StartFacebook;

public sealed record FacebookAuthorizationModel(string AuthorizationUrl, string State) {
    public override string ToString() => nameof(FacebookAuthorizationModel);
}
