using System.ComponentModel;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Hydration.Application.Commands.CreateHydrationFromOperation;
using FoodDiary.Modules.Hydration.Application.Commands.UpdateHydrationEntry;
using FoodDiary.Modules.Hydration.Application.Models;
using FoodDiary.Modules.Hydration.Contracts.Models;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.Hydration.Presentation.Plugin;

[McpServerToolType]
public sealed class HydrationPluginTools(ISender sender, IHttpContextAccessor http) {
    [McpServerTool(Name = RecipePluginAccess.LogWaterTool, Title = "Log water in FoodDiary", ReadOnly = false,
        Destructive = false, OpenWorld = false, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.LogWaterScope + "\"]}]")]
    [Description("Record a measured amount of water after the user explicitly asks. Use a new operation ID for a separate drink.")]
    public async Task<CallToolResult> LogWaterAsync(
        [Description("A UUID for this drink. Reuse exactly the same UUID and input on retry.")] Guid operationId,
        [Description("ISO 8601 time of the drink including Z or a numeric UTC offset.")] string timestamp,
        [Description("The consumed amount in milliliters.")] int amountMl,
        CancellationToken cancellationToken) {
        if (operationId == Guid.Empty || !RecipePluginAccess.TryParseDiaryTimestamp(timestamp, out DateTime utc)) {
            return Error("Provide a drink operation ID and a timestamp with a UTC offset.");
        }

        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Result<HydrationOperationModel> result = await sender.Send(
            new CreateHydrationFromOperationCommand(owner, operationId, utc, amountMl), cancellationToken);
        if (result.IsFailure) {
            return Error("FoodDiary could not log water. Check the amount and use the original details when retrying a drink.");
        }

        HydrationOperationModel entry = result.Value;
        return Reply(new HydrationEntryModel(entry.EntryId, entry.TimestampUtc, entry.AmountMl));
    }

    [McpServerTool(Name = RecipePluginAccess.CorrectWaterTool, Title = "Correct a FoodDiary water entry", ReadOnly = false,
        Destructive = true, OpenWorld = false, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.UpdateWaterScope + "\"]}]")]
    [Description("Correct the amount or time of an existing water entry after the user asks. Read the diary entry first.")]
    public async Task<CallToolResult> CorrectWaterAsync(Guid entryId,
        [Description("The current timestamp from list_diary_entries, including its UTC offset.")] string expectedTimestamp,
        [Description("The current amount in milliliters from list_diary_entries.")] int expectedAmountMl,
        CancellationToken cancellationToken,
        [Description("New amount in milliliters.")] int? amountMl = null,
        [Description("New ISO 8601 timestamp with a UTC offset.")] string? timestamp = null) {
        if (entryId == Guid.Empty || expectedAmountMl <= 0 ||
            !RecipePluginAccess.TryParseDiaryTimestamp(expectedTimestamp, out DateTime expected) ||
            (amountMl is null && timestamp is null)) {
            return Error("Read the current water entry before correcting the amount or time.");
        }

        DateTime? newTimestamp = null;
        if (timestamp is not null) {
            if (!RecipePluginAccess.TryParseDiaryTimestamp(timestamp, out DateTime utc)) {
                return Error("Provide the new water entry time with a UTC offset.");
            }
            newTimestamp = utc;
        }

        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Result<HydrationEntryModel> result = await sender.Send(
            new UpdateHydrationEntryCommand(owner, entryId, newTimestamp, amountMl) { Observed = (expected, expectedAmountMl) },
            cancellationToken);
        if (result.IsSuccess) {
            return Reply(result.Value);
        }
        return result.Error.Kind is ErrorKind.Conflict or ErrorKind.NotFound
            ? Error("FoodDiary could not match the water entry. Read the diary again before retrying.")
            : Error("FoodDiary could not correct this water entry. Check the new amount or time.");
    }

    private static CallToolResult Reply(HydrationEntryModel entry) {
        JsonElement payload = JsonSerializer.SerializeToElement(entry, JsonSerializerOptions.Web);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static CallToolResult Error(string message) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = message }],
    };
}
