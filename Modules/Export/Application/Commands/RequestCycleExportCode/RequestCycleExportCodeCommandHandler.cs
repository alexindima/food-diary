using System.Globalization;
using System.Security.Cryptography;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Commands.RequestCycleExportCode;

public sealed class RequestCycleExportCodeCommandHandler(
    ISender sender, ICurrentUserAccessService access, IUserConfirmationProfileReader profiles,
    ICycleExportCodeStore store, ICycleExportCodeDelivery delivery)
    : ICommandHandler<RequestCycleExportCodeCommand, Result<CycleExportCodeModel>> {
    public async Task<Result<CycleExportCodeModel>> Handle(RequestCycleExportCodeCommand command, CancellationToken cancellationToken) {
        Result<CycleExportConfirmation> resolved = await CycleExportConfirmation.ResolveAsync(
            sender, access, profiles, command.UserId, command.DateFrom, command.DateTo,
            command.TimeZoneOffsetMinutes, command.Channel, cancellationToken);
        if (resolved.IsFailure) {
            return Result.Failure<CycleExportCodeModel>(resolved.Error);
        }

        CycleExportConfirmation target = resolved.Value;
        Guid owner = target.Source.Owner.Value;
        var challengeId = Guid.NewGuid();
        string code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        if (!await store.TryIssueAsync(owner, challengeId, target.Binding, code, cancellationToken)) {
            return Result.Failure<CycleExportCodeModel>(
                new Error("CycleExport.RateLimited", "Please wait before requesting another code.", ErrorKind.RateLimited));
        }

        bool sent = false;
        try {
            sent = await delivery.SendAsync(command.Channel, target.Destination, target.Language,
                code, command.DateFrom, command.DateTo, cancellationToken);
        } finally {
            if (!sent) {
                // Revoke even if the request was cancelled while the provider was responding.
                using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                await store.RevokeAsync(owner, challengeId, cleanup.Token);
            }
        }
        if (!sent) {
            return Result.Failure<CycleExportCodeModel>(
                new Error("CycleExport.DeliveryFailed", "Could not send the confirmation code.", ErrorKind.ExternalFailure));
        }

        return Result.Success(new CycleExportCodeModel(
            challengeId, ICycleExportCodeStore.LifetimeSeconds, ICycleExportCodeStore.ResendAfterSeconds));
    }
}
