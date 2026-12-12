namespace FoodDiary.Development.Mcp.Protocol;

public sealed record BackendWriteGuarantees(
    string? Request,
    string? Path,
    int? Line,
    IReadOnlyList<string> Markers,
    string CommitOwner,
    string ReplayMode,
    IReadOnlyList<WriteTestLink> Tests,
    bool TestsTruncated,
    string? UnknownReason = null) {
    public string Interpretation => "Declared mediator policy only. Test links identify source evidence and do not report test execution.";

    internal static BackendWriteGuarantees Unknown(string reason) =>
        new(Request: null, Path: null, Line: null, [], "unknown", "unknown", [], TestsTruncated: false, reason);
}
