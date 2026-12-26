using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Cycles.Domain.Entities;

namespace FoodDiary.Modules.Cycles.Application.Services;

internal static class CycleHistory {
    internal sealed record CycleStart(DateOnly Date, DateOnly? ConfirmedEnd, bool Excluded);

    public static CycleStart[] Resolve(CycleProfileReadModel profile) =>
        Resolve(
            (profile.MenstrualEpisodes ?? [])
                .Where(static episode => episode.Status == MenstrualEpisodeStatus.Confirmed)
                .Select(static episode => new CycleStart(episode.StartDate, episode.EndDate, episode.ExcludedFromPredictions)),
            profile.BleedingEntries
                .Where(static entry => entry.Type == BleedingType.Bleeding && entry.Flow != CycleFlowLevel.None)
                .Select(static entry => entry.Date));

    public static CycleStart[] Resolve(CycleProfile profile) =>
        Resolve(
            profile.MenstrualEpisodes
                .Where(static episode => episode.Status == MenstrualEpisodeStatus.Confirmed)
                .Select(static episode => new CycleStart(episode.StartDate, episode.EndDate, episode.ExcludedFromPredictions)),
            profile.BleedingEntries
                .Where(static entry => entry.Type == BleedingType.Bleeding && entry.Flow != CycleFlowLevel.None)
                .Select(static entry => entry.Date));

    // An excluded start still ends the previous cycle. Filtering it out before pairing
    // consecutive boundaries would create an artificially long interval.
    public static IEnumerable<(CycleStart Start, DateOnly Next)> Completed(CycleStart[] starts) {
        for (int index = 0; index + 1 < starts.Length; index++) {
            if (!starts[index].Excluded) {
                yield return (starts[index], starts[index + 1].Date);
            }
        }
    }

    private static CycleStart[] Resolve(IEnumerable<CycleStart> confirmed, IEnumerable<DateOnly> bleeding) {
        CycleStart[] ranges = [.. confirmed.OrderBy(static start => start.Date)];
        DateOnly[] dates = [.. bleeding.Distinct().Order()];
        var starts = new List<CycleStart>(ranges);
        int range = 0;
        for (int index = 0; index < dates.Length;) {
            DateOnly start = dates[index];
            DateOnly end = start;
            while (++index < dates.Length && dates[index].DayNumber - end.DayNumber <= 2) {
                end = dates[index];
            }

            // Match CycleProfile's two-day tolerance, including the entire confirmed range.
            while (range < ranges.Length && (ranges[range].ConfirmedEnd ?? ranges[range].Date).DayNumber < start.DayNumber - 2) {
                range++;
            }
            if (range == ranges.Length || ranges[range].Date.DayNumber > end.DayNumber + 2) {
                starts.Add(new CycleStart(start, ConfirmedEnd: null, Excluded: false));
            }
        }
        return [.. starts.OrderBy(static start => start.Date)];
    }
}
