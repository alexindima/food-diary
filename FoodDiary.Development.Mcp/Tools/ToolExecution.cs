using System.Text.Json;
using System.Text.Json.Serialization;
using FoodDiary.Development.Mcp.Diagnostics;
using FoodDiary.Development.Mcp.Protocol;
using FoodDiary.Development.Mcp.Wiki;
using ModelContextProtocol.Protocol;

namespace FoodDiary.Development.Mcp.Tools;

public static class ToolExecution {
    private static readonly JsonSerializerOptions JsonOptions =
        new(JsonSerializerDefaults.Web) {
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        };

    public static async Task<string> RunJsonAsync<T>(
        Func<Task<T>> operation,
        CancellationToken cancellationToken) {
        DevelopmentMcpResult<T> result = await RunAsync(operation, cancellationToken);
        return JsonSerializer.Serialize(result, JsonOptions);
    }

    public static async Task<DevelopmentMcpResult<T>> RunAsync<T>(
        Func<Task<T>> operation,
        CancellationToken cancellationToken,
        bool readOnly = true) {
        try {
            return new DevelopmentMcpResult<T>(
                Success: true,
                Data: await operation(),
                ErrorCode: null,
                ErrorMessage: null,
                ReadOnly: readOnly);
        } catch (DevelopmentMcpException exception) {
            return Failure<T>(exception.ErrorCode, exception.Message, readOnly);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            return Failure<T>(
                DevelopmentMcpErrorCodes.Cancelled,
                "The MCP tool call was cancelled.", readOnly);
        } catch (Exception exception) {
            WikiSessionUsage.RecordUnexpected(exception);
            return Failure<T>(
                DevelopmentMcpErrorCodes.Unexpected,
                exception.Message, readOnly);
        }
    }

    public static async Task<CallToolResult> RunToolAsync<T>(
        Func<Task<T>> operation,
        CancellationToken cancellationToken,
        bool readOnly = true) {
        DevelopmentMcpResult<T> result = await RunAsync(operation, cancellationToken, readOnly);
        return new CallToolResult {
            StructuredContent = JsonSerializer.SerializeToElement(result, JsonOptions),
            IsError = !result.Success,
            Content = [new TextContentBlock {
                Text = result.Success
                    ? SuccessMessage(result.Data)
                    : $"{result.ErrorCode}: {result.ErrorMessage}",
            }],
        };
    }

    private static string SuccessMessage<T>(T data) {
        if (data is DevelopmentContext context && context.RetrievalWarnings.Count > 0) {
            return context.RetrievalWarnings[0];
        }
        if (data is WikiCommandResult { StructuredOutput: { ValueKind: JsonValueKind.Object } output } &&
            output.TryGetProperty("status", out JsonElement status) && string.Equals(status.GetString(), "no-match", StringComparison.Ordinal)) {
            return "No matching indexed symbol was found. See warnings and nextSteps for scope and recovery.";
        }
        return "Structured FoodDiary development context is available.";
    }

    private static DevelopmentMcpResult<T> Failure<T>(string errorCode, string errorMessage, bool readOnly) =>
        new(
            Success: false,
            Data: default,
            ErrorCode: errorCode,
            ErrorMessage: errorMessage,
            ReadOnly: readOnly);
}
