namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleContractLink(
    string OwnerModule,
    string Symbol,
    string DeclarationPath,
    IReadOnlyList<string> ConsumerPaths,
    IReadOnlyList<string> TestPaths,
    int ConsumerCount = 0,
    int ConsumerAreaCount = 0,
    int TestCount = 0,
    IReadOnlyList<string>? HandlerTestPaths = null,
    int HandlerTestCount = 0,
    IReadOnlyList<string>? ConsumerAreas = null,
    IReadOnlyList<string>? ImplementationPaths = null,
    int ImplementationCount = 0,
    ModuleContractBridge? Via = null,
    IReadOnlyList<string>? OwnerReferencePaths = null,
    int OwnerReferenceCount = 0) {
    internal static bool IsPortSymbol(string symbol) => symbol.Length > 2 && symbol[0] == 'I' && char.IsUpper(symbol[1]);

    internal static bool IsModuleModel(string path) =>
        path.Split('/', 5) is ["Modules", _, "Contracts", "Models", _];

    // An identifier is incidental only when the sample cannot show even one
    // consumer per area. A port such as IResolveUserId still represents behavior.
    internal static bool IsIdentifier(string symbol) =>
        symbol.EndsWith("Id", StringComparison.Ordinal) && !IsPortSymbol(symbol);

    internal bool IsBroadIdentifier => ConsumerAreaCount > ConsumerPaths.Count && IsIdentifier(Symbol);
}
