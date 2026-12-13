namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleContractScope(
    bool Ready,
    IReadOnlyList<ModuleContractLink> Links,
    bool Truncated,
    int AmbiguousContracts,
    string? UnavailableReason = null,
    int MatchingContracts = 0,
    IReadOnlyList<ModuleTransactionCall>? TransactionCalls = null) {
    public string Interpretation => "Counts precede sampling. Consumer paths cross module or project boundaries. Test paths mention the contract. Handler test paths mention a consuming handler. Implementations and transaction calls are indexed source evidence. Verify runtime wiring, execution order and coverage in source.";
}
