namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleContractBridge(
    string SourcePath,
    string ServiceSymbol,
    string DeclarationPath,
    string ImplementationPath);
