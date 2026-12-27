using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Application.Authentication.Services;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.AdminSsoStart;

public sealed class AdminSsoStartCommandHandler(
    IAdminSsoService adminSsoService,
    IUserAuthenticationIdentityService userIdentityService,
    TimeProvider dateTimeProvider,
    PrivilegedSessionService privilegedSessions)
    : ICommandHandler<AdminSsoStartCommand, Result<AdminSsoStartModel>> {
    public async Task<Result<AdminSsoStartModel>> Handle(
        AdminSsoStartCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            command.UserId,
            Errors.Validation.Invalid(nameof(command.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<AdminSsoStartModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<UserAuthenticationPrincipalModel> principalResult = await userIdentityService
            .GetAuthenticationPrincipalAsync(
                userId,
                dateTimeProvider.GetUtcNow().UtcDateTime,
                cancellationToken);
        if (principalResult.IsFailure) {
            Error error = string.Equals(principalResult.Error.Code, "User.NotFound", StringComparison.Ordinal)
                ? AuthenticationErrors.InvalidCredentials
                : principalResult.Error;
            return Result.Failure<AdminSsoStartModel>(error);
        }

        if (!principalResult.Value.Roles.Contains(RoleNames.Admin, StringComparer.Ordinal)) {
            return Result.Failure<AdminSsoStartModel>(IdentityErrors.AdminSsoForbidden);
        }

        if (command.SessionId == Guid.Empty || command.SecurityVersion != principalResult.Value.SecurityVersion) {
            return Result.Failure<AdminSsoStartModel>(AuthenticationErrors.InvalidCredentials);
        }

        if (!await privilegedSessions.IsConfirmedAsync(userId, command.SessionId, allowAdminSession: false, cancellationToken)) {
            return Result.Failure<AdminSsoStartModel>(IdentityErrors.ReauthenticationRequired);
        }

        var issuer = new AdminSsoIssuer(userId, command.SessionId, principalResult.Value.SecurityVersion);
        AdminSsoCode code = await adminSsoService.CreateCodeAsync(issuer, cancellationToken);
        var response = new AdminSsoStartModel(code.Code, code.ExpiresAtUtc);
        return Result.Success(response);
    }
}
