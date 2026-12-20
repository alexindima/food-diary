using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramBotAuth;

public sealed class TelegramBotAuthCommandHandler(
    IUserAuthenticationIdentityService userIdentityService,
    TimeProvider dateTimeProvider,
    IAuthenticationTokenService authenticationTokenService) : ICommandHandler<TelegramBotAuthCommand, Result<AuthenticationModel>> {
    public async Task<Result<AuthenticationModel>> Handle(TelegramBotAuthCommand command, CancellationToken cancellationToken) {
        Result<UserAuthenticationPrincipalModel> authenticationResult = await userIdentityService
            .AuthenticateTelegramAsync(
                command.TelegramUserId,
                dateTimeProvider.GetUtcNow().UtcDateTime,
                cancellationToken);
        if (authenticationResult.IsFailure) {
            return Result.Failure<AuthenticationModel>(authenticationResult.Error);
        }

        UserAuthenticationPrincipalModel principal = authenticationResult.Value;
        var client = new AuthenticationClientContext("telegram-bot", command.ClientContext?.IpAddress, command.ClientContext?.UserAgent);
        IssuedAuthenticationTokens tokens = await authenticationTokenService
            .IssueFromPrincipalAsync(principal, cancellationToken, client);
        if (string.IsNullOrEmpty(tokens.AccessToken)) {
            return Result.Failure<AuthenticationModel>(AuthenticationErrors.InvalidToken);
        }
        return Result.Success(new AuthenticationModel(tokens.AccessToken, tokens.RefreshToken, principal.User, tokens.BrowserSession));
    }
}
