using FoodDiary.Development.Mcp.Wiki;
using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Development.Mcp.Diagnostics;

[ExcludeFromCodeCoverage]
public sealed record ServerStatus(
    string Version,
    ServerRuntimeIdentity RuntimeIdentity,
    string RepositoryRoot,
    string GitHead,
    bool RunningCodeMatchesRepositoryHead,
    bool WorktreeDirty,
    string WorktreeFingerprint,
    string SourceFingerprint,
    bool IndexesMatchWorktree,
    bool RunningCodeIncludesWorktreeChanges,
    IReadOnlyList<string> SourceChangedPaths,
    IReadOnlyList<string> DerivedWikiPaths,
    IReadOnlyList<string> ReviewMetadataPaths,
    bool WikiAvailable,
    bool IndexFilesPresent,
    string DeepFreshness,
    string? LastVerifiedCommit,
    DateTimeOffset? LastVerifiedAtUtc,
    string? IndexFingerprint,
    string IndexStatusCode,
    string IndexCheckSummary,
    IReadOnlyList<WikiIndexStatus> Indexes,
    WikiRuntimeMetrics RuntimeMetrics,
    DateTimeOffset CheckedAtUtc,
    bool ReadOnly = true,
    string GenerationFreshness = "unverified",
    DateTimeOffset? LastGenerationCheckAtUtc = null) {
    public string RuntimeGuidance => RunningCodeIncludesWorktreeChanges
        ? "MCP source fingerprint matches the running assembly, independent of the Git label."
        : "The running source fingerprint is missing or differs. Rebuild and reconnect before relying on new tools.";

    public string IndexGuidance => (IndexFilesPresent, IndexesMatchWorktree, GenerationFreshness) switch {
        (false, _, _) => "Restore the missing generated indexes with wiki.ps1 update.",
        (_, true, _) => "Full Wiki verification matches the current sources and indexes.",
        (_, _, "verified") => "Generated indexes are current. Run wiki.ps1 verify for full verification.",
        _ => "Check affected generated indexes before verification. Each context query validates its own SQLite snapshot.",
    };
}
