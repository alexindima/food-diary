using System.Globalization;
using System.Text;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Export.Application.Models;

namespace FoodDiary.Modules.Export.Application.Services;

public static class CycleCsvGenerator {
    public static byte[] Generate(
        CycleModel cycle,
        DateOnly dateFrom,
        DateOnly dateTo,
        CycleExportScope scope = CycleExportScope.Standard) {
        var sb = new StringBuilder();
        sb.AppendLine("RecordType,Date,EndDate,Category,Value,Flow,Intensity,TemperatureCelsius,OvulationTest,CervicalFluid,HadSex,Notes");
        // The tracking mode itself may disclose pregnancy, even without a profile note.
        if (scope == CycleExportScope.Sensitive) {
            AppendProfile(sb, cycle);
        }
        AppendConfirmedPeriods(sb, cycle, dateFrom, dateTo);
        AppendBleedingEntries(sb, cycle, dateFrom, dateTo, scope);
        AppendSymptoms(sb, cycle, dateFrom, dateTo, scope);
        if (scope == CycleExportScope.Sensitive) {
            AppendFertilitySignals(sb, cycle, dateFrom, dateTo);
            AppendDayNotes(sb, cycle, dateFrom, dateTo);
            AppendFactors(sb, cycle, dateFrom, dateTo);
        }

        byte[] preamble = Encoding.UTF8.GetPreamble();
        byte[] content = Encoding.UTF8.GetBytes(sb.ToString());
        byte[] result = new byte[preamble.Length + content.Length];
        preamble.CopyTo(result, 0);
        content.CopyTo(result, preamble.Length);
        return result;
    }

    private static void AppendProfile(StringBuilder sb, CycleModel cycle) {
        AppendRow(
            sb,
            "Profile",
            cycle.TrackingStartDate,
            endDate: null,
            category: "Mode",
            value: cycle.Mode.ToString(),
            flow: null,
            intensity: null,
            temperatureCelsius: null,
            ovulationTest: null,
            cervicalFluid: null,
            hadSex: null,
            notes: cycle.Notes);
    }

    private static void AppendConfirmedPeriods(StringBuilder sb, CycleModel cycle, DateOnly dateFrom, DateOnly dateTo) {
        // A start without a recorded end is one known date, not continuing bleeding.
        foreach (MenstrualEpisodeModel period in (cycle.MenstrualEpisodes ?? [])
                     .Where(item => item.Status == MenstrualEpisodeStatus.Confirmed &&
                                    OverlapsRange(item.StartDate, item.EndDate ?? item.StartDate, dateFrom, dateTo))
                     .OrderBy(item => item.StartDate)) {
            AppendRow(sb, "MenstrualEpisode", period.StartDate, period.EndDate, category: "Confirmed",
                value: null, flow: null, intensity: null, temperatureCelsius: null,
                ovulationTest: null, cervicalFluid: null, hadSex: null, notes: null);
        }
    }

    private static void AppendBleedingEntries(StringBuilder sb, CycleModel cycle, DateOnly dateFrom, DateOnly dateTo, CycleExportScope scope) {
        foreach (BleedingEntryModel entry in cycle.BleedingEntries.Where(entry => IsInRange(entry.Date, dateFrom, dateTo)).OrderBy(entry => entry.Date).ThenBy(entry => entry.Type)) {
            AppendRow(
                sb,
                "Bleeding",
                entry.Date,
                endDate: null,
                category: entry.Type.ToString(),
                value: null,
                flow: entry.Flow.ToString(),
                intensity: entry.PainImpact,
                temperatureCelsius: null,
                ovulationTest: null,
                cervicalFluid: null,
                hadSex: null,
                notes: scope == CycleExportScope.Sensitive ? entry.Notes : null);
        }
    }

    private static void AppendSymptoms(StringBuilder sb, CycleModel cycle, DateOnly dateFrom, DateOnly dateTo, CycleExportScope scope) {
        foreach (CycleSymptomEntryModel entry in cycle.Symptoms.Where(entry => IsInRange(entry.Date, dateFrom, dateTo)).OrderBy(entry => entry.Date).ThenBy(entry => entry.Category)) {
            AppendRow(
                sb,
                "Symptom",
                entry.Date,
                endDate: null,
                category: entry.Category.ToString(),
                value: scope == CycleExportScope.Sensitive ? string.Join('|', entry.Tags) : null,
                flow: null,
                intensity: entry.Intensity,
                temperatureCelsius: null,
                ovulationTest: null,
                cervicalFluid: null,
                hadSex: null,
                notes: scope == CycleExportScope.Sensitive ? entry.Note : null);
        }
    }

    private static void AppendFertilitySignals(StringBuilder sb, CycleModel cycle, DateOnly dateFrom, DateOnly dateTo) {
        foreach (FertilitySignalModel signal in cycle.FertilitySignals.Where(signal => IsInRange(signal.Date, dateFrom, dateTo)).OrderBy(signal => signal.Date)) {
            AppendRow(
                sb,
                "FertilitySignal",
                signal.Date,
                endDate: null,
                category: null,
                value: null,
                flow: null,
                intensity: null,
                temperatureCelsius: signal.BasalBodyTemperatureCelsius,
                ovulationTest: signal.OvulationTestResult?.ToString(),
                cervicalFluid: signal.CervicalFluid,
                hadSex: signal.HadSex,
                notes: signal.Notes);
        }
    }

    private static void AppendDayNotes(StringBuilder sb, CycleModel cycle, DateOnly dateFrom, DateOnly dateTo) {
        foreach (CycleDayNoteModel note in (cycle.DayNotes ?? []).Where(note => IsInRange(note.Date, dateFrom, dateTo)).OrderBy(note => note.Date)) {
            AppendRow(sb, "DayNote", note.Date, endDate: null, category: null, value: null, flow: null,
                intensity: null, temperatureCelsius: null, ovulationTest: null, cervicalFluid: null, hadSex: null, notes: note.Notes);
        }
    }

    private static void AppendFactors(StringBuilder sb, CycleModel cycle, DateOnly dateFrom, DateOnly dateTo) {
        foreach (CycleFactorModel factor in cycle.Factors.Where(factor => OverlapsRange(factor.StartDate, factor.EndDate, dateFrom, dateTo)).OrderBy(factor => factor.StartDate).ThenBy(factor => factor.Type)) {
            AppendRow(
                sb,
                "Factor",
                factor.StartDate,
                factor.EndDate,
                category: factor.Type.ToString(),
                value: null,
                flow: null,
                intensity: null,
                temperatureCelsius: null,
                ovulationTest: null,
                cervicalFluid: null,
                hadSex: null,
                notes: factor.Notes);
        }
    }

    private static void AppendRow(
        StringBuilder sb,
        string recordType,
        DateOnly date,
        DateOnly? endDate,
        string? category,
        string? value,
        string? flow,
        int? intensity,
        double? temperatureCelsius,
        string? ovulationTest,
        string? cervicalFluid,
        bool? hadSex,
        string? notes) {
        string[] fields = [
            recordType,
            FormatDate(date),
            endDate.HasValue ? FormatDate(endDate.Value) : "",
            category ?? "",
            value ?? "",
            flow ?? "",
            intensity?.ToString(CultureInfo.InvariantCulture) ?? "",
            temperatureCelsius?.ToString("0.##", CultureInfo.InvariantCulture) ?? "",
            ovulationTest ?? "",
            cervicalFluid ?? "",
            hadSex?.ToString(CultureInfo.InvariantCulture) ?? "",
            notes ?? "",
        ];

        sb.AppendLine(string.Join(',', fields.Select(CsvFieldEscaper.Escape)));
    }

    private static bool IsInRange(DateOnly date, DateOnly dateFrom, DateOnly dateTo) =>
        date >= dateFrom && date <= dateTo;

    private static bool OverlapsRange(DateOnly startDate, DateOnly? endDate, DateOnly dateFrom, DateOnly dateTo) =>
        startDate <= dateTo && (endDate is null || endDate.Value >= dateFrom);

    private static string FormatDate(DateOnly value) =>
        value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

}
