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
    int OwnerReferenceCount = 0);
