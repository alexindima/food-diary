namespace FoodDiary.Development.Mcp.Protocol;

public sealed record ModuleTransactionCall(string Path, string Method, int Line);
