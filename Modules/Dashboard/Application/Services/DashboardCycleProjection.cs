using FoodDiary.Modules.Cycles.Contracts.Models;

namespace FoodDiary.Modules.Dashboard.Application.Services;

internal static class DashboardCycleProjection {
    public static CycleModel? ForWeek(CycleModel? cycle, DateOnly selected) {
        if (cycle?.HideFromDashboard != false) {
            return null;
        }

        // Day zero is Monday. Day numbers keep the calculation valid at calendar boundaries.
        const int weekLength = 7;
        int monday = selected.DayNumber - (selected.DayNumber % weekLength);
        int nextMonday = monday + weekLength;
        bool Visible(DateOnly date) => date.DayNumber >= monday && date.DayNumber < nextMonday;

        IReadOnlyCollection<MenstrualEpisodeModel> episodes = cycle.MenstrualEpisodes ?? [];
        MenstrualEpisodeModel? previous = episodes
            .Where(item => item.StartDate.DayNumber < monday)
            .MaxBy(item => item.StartDate);

        // The quick editor can switch between these seven days without fetching a new snapshot.
        // Keep its notes intact. For other logs the week strip only needs presence by date.
        return cycle with {
            Notes = null,
            Factors = [],
            Consents = [],
            PredictionRevisions = [],
            DayNotes = [.. (cycle.DayNotes ?? []).Where(item => Visible(item.Date))],
            BleedingEntries = [.. cycle.BleedingEntries.Where(item => Visible(item.Date))
                .Select(item => item with { Notes = null, PainImpact = null })],
            Symptoms = [.. cycle.Symptoms.Where(item => Visible(item.Date))
                .Select(item => item with { Tags = [], Note = null })],
            FertilitySignals = [.. cycle.FertilitySignals.Where(item => Visible(item.Date))
                .Select(item => item with {
                    BasalBodyTemperatureCelsius = null, OvulationTestResult = null,
                    CervicalFluid = null, HadSex = null, Notes = null,
                })],
            MenstrualEpisodes = [.. episodes.Where(item => item == previous ||
                (item.StartDate.DayNumber < nextMonday && (item.EndDate ?? item.StartDate).DayNumber >= monday))],
            Predictions = cycle.Predictions is null ? null : cycle.Predictions with {
                OvulationFrom = null,
                OvulationTo = null,
                PmsWindowStart = null,
                PmsWindowEnd = null,
            },
        };
    }
}
