namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleContractLink(
    string OwnerModule,
    string Symbol,
    string DeclarationPath,
    IReadOnlyList<string> ConsumerPaths,
    IReadOnlyList<string> TestPaths);
