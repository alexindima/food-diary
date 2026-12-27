using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Domain.Events;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.EventHandlers;

public sealed class RecommendationAuthorLabels(IUserDietologistProfileReadService profiles) {
    // Only events from the same creation attempt share a display label. A retry creates fresh IDs.
    private readonly Dictionary<(UserId, RecommendationId), Batch> _pending = [];

    internal void RegisterBatch(UserId author, IReadOnlyList<RecommendationId> ids) {
        if (ids.Count < 2) {
            return;
        }
        var batch = new Batch();
        foreach (RecommendationId id in ids) {
            _pending.Add((author, id), batch);
        }
    }

    internal async Task<string> ResolveAsync(RecommendationCreatedDomainEvent created, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        _pending.Remove((created.DietologistUserId, created.RecommendationId), out Batch? batch);
        if (batch?.Label is { } label) {
            return label;
        }
        string name = ResolveDietologistLabel(await profiles.FindByIdAsync(created.DietologistUserId, cancellationToken));
        if (batch is not null) {
            batch.Label = name;
        }
        return name;
    }

    private sealed class Batch {
        public string? Label { get; set; }
    }

    private static string ResolveDietologistLabel(UserDietologistProfileModel? dietologist) {
        if (dietologist is null) {
            return string.Empty;
        }

        string fullName = $"{dietologist.FirstName} {dietologist.LastName}".Trim();

        return string.IsNullOrWhiteSpace(fullName) || dietologist.Email is null
            ? DietologistProfileDisplayName.Resolve(dietologist)
            : $"{fullName} ({dietologist.Email})";
    }
}
