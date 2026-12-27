using System.ComponentModel.DataAnnotations;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Export.Application.Abstractions.Common;

namespace FoodDiary.Modules.Export.Presentation.Requests;

public sealed class SensitiveCycleExportHttpRequest(
    DateTime dateFrom,
    DateTime dateTo,
    [MaxLength(AuthenticationInputLimits.MaximumPasswordLength)] string currentPassword = "",
    int? timeZoneOffsetMinutes = null) : IValidatableObject {
    public DateTime DateFrom { get; init; } = dateFrom;
    public DateTime DateTo { get; init; } = dateTo;

    [MaxLength(AuthenticationInputLimits.MaximumPasswordLength)]
    public string CurrentPassword { get; init; } = currentPassword;

    public Guid? ChallengeId { get; init; }

    [MaxLength(6), RegularExpression("^[0-9]{6}$")]
    public string? ConfirmationCode { get; init; }

    [MaxLength(8), RegularExpression("^(email|telegram)$")]
    public string? Channel { get; init; }

    [Range(ExportInputLimits.MinimumTimeZoneOffsetMinutes, ExportInputLimits.MaximumTimeZoneOffsetMinutes)]
    public int? TimeZoneOffsetMinutes { get; init; } = timeZoneOffsetMinutes;

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) {
        if (ChallengeId is null && Channel is null && ConfirmationCode is null) {
            if (string.IsNullOrWhiteSpace(CurrentPassword)) {
                yield return new ValidationResult("A password or confirmation code is required.", [nameof(CurrentPassword)]);
            }
        } else if (!string.IsNullOrEmpty(CurrentPassword) || ChallengeId.GetValueOrDefault() == Guid.Empty ||
                   string.IsNullOrEmpty(Channel) || string.IsNullOrEmpty(ConfirmationCode)) {
            yield return new ValidationResult("Provide a complete code confirmation without a password.", [nameof(ConfirmationCode)]);
        }
    }
}
