using System.ComponentModel;
using System.Diagnostics.CodeAnalysis;
using FoodDiary.Development.Mcp.Diagnostics;
using FoodDiary.Development.Mcp.Protocol;
using FoodDiary.Development.Mcp.Wiki;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Development.Mcp.Tools;

[McpServerToolType]
[ExcludeFromCodeCoverage]
public sealed class WikiTools(WikiQueryService queries, IServerStatusService statusService) {
    [McpServerTool(Name = "get_change_context", ReadOnly = true, Idempotent = true)]
    [Description("Builds a source-linked FoodDiary change brief from the repository wiki. The wiki is navigation; verify conclusions in its declared authoritative sources.")]
    public Task<CallToolResult> GetChangeContextAsync(
        [Description("The intended code or architecture change.")] string intent,
        [Description("Optional planned path inside the checkout. Accepts a repository-relative or absolute path.")] string? plannedPath = null,
        [Description("Return the complete Wiki brief instead of the compact default summary.")] bool includeDetailedContext = false,
        [Description("Include verbose raw Wiki output for diagnostics. Defaults to false.")] bool includeRawOutput = false,
        CancellationToken cancellationToken = default) =>
        ToolExecution.RunToolAsync(
            async () => {
                WikiCommandResult result = await queries
                    .GetChangeContextAsync(intent, plannedPath, !includeDetailedContext, cancellationToken);
                if (!includeDetailedContext) {
                    result = result.ToCompactChangeContext(includeRawOutput: includeRawOutput);
                }
                return includeRawOutput ? result : result.WithoutRawOutput();
            },
            cancellationToken);

    [McpServerTool(Name = "trace_backend_flow", ReadOnly = true, Idempotent = true)]
    [Description("Traces a FoodDiary backend flow. Exact request and handler traces include declared commit ownership, receipt replay conditions and related test sources when available.")]
    public Task<CallToolResult> TraceBackendFlowAsync(
        [Description("Command, query, route, handler, or feature to trace.")] string query,
        [Description("Return the complete trace graph instead of the compact default summary.")] bool includeDetailedContext = false,
        [Description("Include verbose raw Wiki output for diagnostics. Defaults to false.")] bool includeRawOutput = false,
        CancellationToken cancellationToken = default) =>
        ToolExecution.RunToolAsync(
            async () => {
                WikiCommandResult result = await queries
                    .TraceBackendFlowAsync(query, cancellationToken);
                if (!includeDetailedContext) {
                    result = result.ToCompactTrace(includeRawOutput: includeRawOutput);
                }
                return includeRawOutput ? result : result.WithoutRawOutput();
            },
            cancellationToken);

    [McpServerTool(Name = "get_test_plan", ReadOnly = true, Idempotent = true)]
    [Description("Builds the focused FoodDiary verification plan for the current change set or an explicit range of Git revisions, optionally narrowed by an intent.")]
    public Task<CallToolResult> GetTestPlanAsync(
        [Description("Optional change intent used to focus the test plan.")] string? intent = null,
        [Description("Optional planned paths inside the checkout, combined with explicit changed paths when both are supplied. Accepts repository-relative or absolute paths.")] string[]? plannedPaths = null,
        [Description("Optional explicit changed paths inside the checkout, relative or absolute. They take precedence over automatic diff selection.")] string[]? changedPaths = null,
        [Description("Optional commands already executed successfully for this worktree. Matching plan items are request-scoped satisfied evidence and are not persisted.")] string[]? executedChecks = null,
        [Description("Optional immutable base revision for compatibility and diff analysis. Required for compatibility analysis on a clean worktree.")] string? baseRevision = null,
        [Description("Optional head revision. Supply it with baseRevision to plan from a committed diff without adding workspace changes.")] string? headRevision = null,
        [Description("Return all focused paths, commands, and scenarios instead of the compact default summary.")] bool includeDetailedContext = false,
        [Description("Include verbose raw Wiki output for diagnostics. Defaults to false.")] bool includeRawOutput = false,
        CancellationToken cancellationToken = default) =>
        ToolExecution.RunToolAsync(
            async () => {
                WikiCommandResult result = await queries
                    .GetTestPlanAsync(intent, plannedPaths, changedPaths, executedChecks, baseRevision, headRevision, cancellationToken);
                if (!includeDetailedContext) {
                    result = result.ToCompactTestPlan(includeRawOutput: includeRawOutput);
                }
                return includeRawOutput ? result : result.WithoutRawOutput();
            },
            cancellationToken);

    [McpServerTool(Name = "get_development_context", ReadOnly = true, Idempotent = true)]
    [Description("Ranks sources and follows cross-module contracts to implementations, participants, transaction call sites and tests. Provide query, intent or both. Use navigationOnly for initial discovery. By default also returns a change brief and test plan. A complete revision range uses the committed Git diff.")]
    public Task<CallToolResult> GetDevelopmentContextAsync(
        [Description("The intended code or architecture change. Defaults to query.")] string? intent = null,
        [Description("Behavior, symptoms, symbol or feature to find. Defaults to intent.")] string? query = null,
        [Description("Optional planned path inside the checkout. Accepts a repository-relative or absolute path.")] string? plannedPath = null,
        [Description("Optional immutable base revision for compatibility and diff analysis. Required for compatibility analysis on a clean worktree.")] string? baseRevision = null,
        [Description("Optional head revision. Defaults to the current worktree HEAD.")] string? headRevision = null,
        [Description("Return detailed search, brief and test-plan payloads. Recover compactOmittedLinks from the contract sample. Graph traversal and sampling limits still apply.")] bool includeDetailedContext = false,
        [Description("Include verbose raw Wiki output for diagnostics. Defaults to false.")] bool includeRawOutput = false,
        [Description("Return ranked sources and module links without running the brief or test planner. A complete revision range always uses full planning.")] bool navigationOnly = false,
        CancellationToken cancellationToken = default) =>
        ToolExecution.RunToolAsync(
            async () => {
                DevelopmentContext result = await queries
                    .GetDevelopmentContextAsync(intent ?? query ?? "", query ?? intent ?? "", plannedPath, baseRevision, headRevision, navigationOnly, cancellationToken);
                if (!includeDetailedContext) {
                    result = result.ToCompact(includeRawOutput);
                }
                return includeRawOutput ? result : result.WithoutRawOutput();
            },
            cancellationToken);

    [McpServerTool(Name = "get_server_status", ReadOnly = true, Idempotent = true)]
    [Description("Returns FoodDiary Development MCP, repository, Git, wiki, and generated-index diagnostics without changing repository state.")]
    public Task<CallToolResult> GetServerStatusAsync(CancellationToken cancellationToken) =>
        ToolExecution.RunToolAsync(
            () => statusService.GetStatusAsync(cancellationToken),
            cancellationToken);
}
