using System.Globalization;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Services;

internal sealed record CycleExportConfirmation(CycleExportSource Source, string Destination, string? Language, string Binding) {
    internal static readonly Error InvalidCode = new("CycleExport.InvalidCode", "Invalid or expired confirmation code.", ErrorKind.Validation);
    private static readonly Error Unavailable = new("CycleExport.Unavailable", "This confirmation method is unavailable.", ErrorKind.Validation);

    internal static async Task<Result<CycleExportConfirmation>> ResolveAsync(
        ISender sender, ICurrentUserAccessService access, IUserConfirmationProfileReader profiles,
        Guid? userId, DateOnly from, DateOnly to, int? offset, string channel, CancellationToken cancellationToken) {
        Result<CycleExportSource> source = await CycleExportSource.LoadAsync(sender, access, userId, from, to, offset, cancellationToken);
        if (source.IsFailure) {
            return Result.Failure<CycleExportConfirmation>(source.Error);
        }

        // Resolve the current verified destination again on redemption, even for an already issued challenge.
        Result<UserConfirmationProfile> result = await profiles.GetConfirmationProfileAsync(source.Value.Owner, cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<CycleExportConfirmation>(result.Error);
        }
        UserConfirmationProfile profile = result.Value;
        string? destination = channel switch {
            "email" => profile.ConfirmedEmail,
            "telegram" when profile.TelegramUserId is > 0 => profile.TelegramUserId.Value.ToString(CultureInfo.InvariantCulture),
            _ => null,
        };
        if (profile.HasPassword || string.IsNullOrWhiteSpace(destination)) {
            return Result.Failure<CycleExportConfirmation>(Unavailable);
        }

        string binding = FormattableString.Invariant(
            $"{source.Value.Cycle.Id:N}|{profile.SecurityVersion}|{from:yyyyMMdd}|{to:yyyyMMdd}|{offset}|{channel}|{destination}");
        return Result.Success(new CycleExportConfirmation(source.Value, destination, profile.Language, binding));
    }
}
