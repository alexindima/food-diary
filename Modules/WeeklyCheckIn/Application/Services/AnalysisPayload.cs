using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

internal static class AnalysisPayload {
    // Bound even the uncompressed representation. The provider adapter must check
    // the final prompt and response token budget independently.
    internal const string QualityPrefix = "diary-v2:";
    private const int MaximumBytes = 32 * 1024;
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) {
        Converters = { new JsonStringEnumConverter<AnalysisCoverageLevel>() },
    };

    public static PreparedAnalysis? Prepare(AnalysisSnapshot snapshot, string language, bool trial) {
        AnalysisEvidence evidence = AnalysisFacts.Calculate(snapshot);
        var input = new AnalysisInput(language, trial ? "trial" : "weekly", snapshot.Days, evidence);
        byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(input, Options);
        if (bytes.Length > MaximumBytes && evidence.Facts.Any(f => f.Kind is "micronutrient")) {
            // Optional reference data must never displace the user's actual meals.
            evidence = evidence with { Facts = [.. evidence.Facts.Where(f => f.Kind is not "micronutrient")] };
            input = input with { Evidence = evidence };
            bytes = JsonSerializer.SerializeToUtf8Bytes(input, Options);
        }
        if (bytes.Length > MaximumBytes) {
            return null;
        }

        // Version the actual input independently of wall time. Earlier weeks only
        // affect it through the matched summary facts that the report can cite.
        string prefix = snapshot.Micronutrients is null ? "diary-v1:" : QualityPrefix;
        string version = prefix + Convert.ToHexStringLower(SHA256.HashData(bytes));
        return new PreparedAnalysis(version, snapshot.CutoffUtc, evidence, evidence.CanGenerate ? input : null);
    }

    public static string DisplayFacts(PreparedAnalysis prepared) =>
        JsonSerializer.Serialize(new { prepared.CutoffUtc, prepared.Evidence }, Options);

    public static AnalysisEvidence? Evidence(string? displayFacts) {
        if (displayFacts is null) {
            return null;
        }
        using var document = JsonDocument.Parse(displayFacts);
        return document.RootElement.GetProperty("evidence").Deserialize<AnalysisEvidence>(Options);
    }

    public static DateTime Cutoff(string displayFacts) {
        using var document = JsonDocument.Parse(displayFacts);
        return document.RootElement.GetProperty("cutoffUtc").GetDateTime();
    }
}
