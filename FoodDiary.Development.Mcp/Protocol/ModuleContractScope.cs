namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleContractScope(
    bool Ready,
    IReadOnlyList<ModuleContractLink> Links,
    bool Truncated,
    int AmbiguousContracts,
    string? UnavailableReason = null) {
    public string Interpretation => "Indexed type references connect a module contract to foreign consumers and example tests. Check source for runtime behavior and test coverage.";
}
