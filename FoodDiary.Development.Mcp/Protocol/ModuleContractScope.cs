namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleContractScope(
    bool Ready,
    IReadOnlyList<ModuleContractLink> Links,
    bool Truncated,
    int AmbiguousContracts,
    string? UnavailableReason = null,
    int MatchingContracts = 0,
    IReadOnlyList<ModuleTransactionCall>? TransactionCalls = null,
    IReadOnlyList<GeneratedClientReference>? GeneratedClientReferences = null) {
    public int? CompactOmittedLinks { get; init; }
    public IReadOnlyList<string>? AdditionalContractSymbols { get; init; }
    public IReadOnlyList<string>? TruncationReasons { get; init; }
    public string Interpretation => "Counts precede sampling. Consumer paths cross module or project boundaries. Owner references stay within the module. Test paths mention the contract. Handler test paths mention a consuming handler. Implementations and transaction calls are indexed source evidence. Generated clients reference a separate DTO with the same name. Verify HTTP routes, runtime wiring, execution order and coverage in source.";
}
