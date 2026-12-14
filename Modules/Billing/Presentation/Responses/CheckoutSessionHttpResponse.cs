using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Filters;

namespace FoodDiary.Modules.Billing.Presentation.Responses;

public sealed record CheckoutSessionHttpResponse(
    string SessionId,
    string Url,
    string Plan) : IIdempotencyReplayDeadline {
    [JsonIgnore]
    public DateTimeOffset? ReplayUntilUtc { get; init; }
}
