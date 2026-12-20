using FoodDiary.Modules.Identity.Application.Authentication.Commands.FacebookLogin;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkFacebook;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.StartFacebook;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookConfiguration;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookStatus;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Mappings;

public static class FacebookHttpMappings {
    public static GetFacebookConfigurationQuery ToConfigurationQuery() => new();

    extension(Guid userId) {
        public GetFacebookStatusQuery ToGetFacebookStatusQuery() => new(new UserId(userId));
    }

    extension(StartFacebookHttpRequest request) {
        public StartFacebookCommand ToCommand(HttpContext context) =>
            new(Browser(context).Begin(context, request.Link));
    }

    extension(FacebookAuthorizationModel authorization) {
        public FacebookAuthorizationHttpResponse ToHttpResponse(HttpContext context, bool link) {
            Browser(context).Write(context, link, authorization.State);
            return new FacebookAuthorizationHttpResponse(authorization.AuthorizationUrl);
        }
    }

    extension(FacebookLoginHttpRequest request) {
        public FacebookLoginCommand ToCommand(HttpContext context) =>
            new(Browser(context).Consume(context, link: false, request.State) ? request.Code : null,
                request.RememberMe, context.ToAuthenticationClientContext("facebook"));
    }

    extension(FacebookLinkHttpRequest request) {
        public LinkFacebookCommand ToCommand(HttpContext context, Guid userId) =>
            new(new UserId(userId), Browser(context).Consume(context, link: true, request.State) ? request.Code : null);
    }

    private static FacebookBrowserState Browser(HttpContext context) =>
        context.RequestServices.GetRequiredService<FacebookBrowserState>();
}
