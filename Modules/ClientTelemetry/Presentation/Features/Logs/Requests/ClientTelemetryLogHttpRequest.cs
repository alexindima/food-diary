using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Requests;

public sealed record ClientTelemetryLogHttpRequest(
    string Category,
    string Name,
    string Level,
    string Timestamp,
    string? Message = null,
    string? Location = null,
    string? Route = null,
    string? PageRoute = null,
    string? SessionId = null,
    string? HttpMethod = null,
    string? Outcome = null,
    double? DurationMs = null,
    double? Value = null,
    int? StatusCode = null,
    string? Unit = null,
    string? BuildVersion = null,
    string? Stack = null,
    JsonElement? Details = null) : IValidatableObject {
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) {
        TimeProvider timeProvider = validationContext.GetService(typeof(TimeProvider)) as TimeProvider ?? TimeProvider.System;
        return ClientTelemetryLogHttpRequestValidation.Validate(this, timeProvider.GetUtcNow());
    }
}
