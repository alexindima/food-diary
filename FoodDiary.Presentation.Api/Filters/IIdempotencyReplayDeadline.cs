namespace FoodDiary.Presentation.Api.Filters;

/// <summary>Server-only deadline for replaying a successful result. A null deadline uses normal cache retention.</summary>
public interface IIdempotencyReplayDeadline {
    DateTimeOffset? ReplayUntilUtc { get; }
}
