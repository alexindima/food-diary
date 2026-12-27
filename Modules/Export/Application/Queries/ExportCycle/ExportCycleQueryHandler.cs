using FoodDiary.Mediator;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Application.Services;

namespace FoodDiary.Modules.Export.Application.Queries.ExportCycle;

public sealed class ExportCycleQueryHandler(
    ISender sender,
    ICurrentUserAccessService currentUserAccessService,
    IUserCredentialVerificationService? credentialVerificationService = null)
    : IQueryHandler<ExportCycleQuery, Result<FileExportResult>> {

    public async Task<Result<FileExportResult>> Handle(
        ExportCycleQuery query,
        CancellationToken cancellationToken) {
        Result<CycleExportSource> source = await CycleExportSource.LoadAsync(
            sender, currentUserAccessService, query.UserId, query.DateFrom, query.DateTo,
            query.TimeZoneOffsetMinutes, cancellationToken);
        if (source.IsFailure) {
            return Result.Failure<FileExportResult>(source.Error);
        }

        if (query.Scope == CycleExportScope.Sensitive) {
            if (credentialVerificationService is null) {
                return Result.Failure<FileExportResult>(
                    Errors.Validation.Invalid(nameof(query.Scope), "Sensitive export is not configured."));
            }

            Result passwordVerification = await credentialVerificationService
                .VerifyPasswordAsync(source.Value.Owner, query.CurrentPassword ?? string.Empty, cancellationToken);
            if (passwordVerification.IsFailure) {
                return Result.Failure<FileExportResult>(passwordVerification.Error);
            }
        }

        return Result.Success(source.Value.Generate(query.Scope));
    }
}
