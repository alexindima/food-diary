using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.BeginPasskeyLogin;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.BeginPasskeyRegistration;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithPasskey;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RegisterPasskey;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokePasskey;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetPasskeys;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.AspNetCore.Http;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Mappings;

public static class PasskeyHttpMappings {
    extension(HttpContext context) {
        public BeginPasskeyLoginCommand ToBeginPasskeyLoginCommand() => new(context.Request.Headers.Origin.ToString());

        public BeginPasskeyRegistrationCommand ToBeginPasskeyRegistrationCommand(Guid userId, Guid sessionId) =>
            new(new PasskeyRegistration(new UserId(userId), sessionId), context.Request.Headers.Origin.ToString());
    }

    extension(PasskeyLoginHttpRequest request) {
        public LoginWithPasskeyCommand ToCommand(HttpContext context) => new(
            new PasskeyProof(context.Request.Headers.Origin.ToString(), request.State, request.CredentialJson),
            context.ToAuthenticationClientContext("passkey"), request.RememberMe, request.ExpectedUserId);
    }

    extension(PasskeyRegistrationHttpRequest request) {
        public RegisterPasskeyCommand ToCommand(HttpContext context, Guid userId, Guid sessionId) => new(
            new PasskeyRegistration(new UserId(userId), sessionId),
            new PasskeyProof(context.Request.Headers.Origin.ToString(), request.State, request.CredentialJson), request.Name);
    }

    extension(Guid userId) {
        public GetPasskeysQuery ToGetPasskeysQuery() => new(new UserId(userId));

        public RevokePasskeyCommand ToRevokePasskeyCommand(Guid sessionId, Guid id) =>
            new(new PasskeyRegistration(new UserId(userId), sessionId), id);
    }

    extension(PasskeyOptions options) {
        public PasskeyOptionsHttpResponse ToHttpResponse() => new(options.OptionsJson, options.State);
    }

    extension(PasskeyModel key) {
        public PasskeyHttpResponse ToHttpResponse() => new(key.Id, key.Name, key.CreatedAtUtc, key.LastUsedAtUtc);
    }
}
