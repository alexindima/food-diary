using Microsoft.AspNetCore.Mvc.Filters;

namespace FoodDiary.Presentation.Api.Filters;

[AttributeUsage(AttributeTargets.Method)]
public sealed class EnableIdempotencyAttribute(bool requireKey = false) : Attribute, IFilterMetadata {
    public bool RequireKey { get; } = requireKey;

    /// <summary>Only on commands that persist a typed receipt atomically with their effects.</summary>
    public bool ReplayCommitted { get; init; }

    /// <summary>UTC deadline on a time-limited response. Keep the key reserved after the deadline.</summary>
    public string? ReplayExpiryProperty { get; init; }

    /// <summary>Reject older cached responses without an explicit server-side replay deadline.</summary>
    public bool RequireReplayDeadline { get; init; }
}
