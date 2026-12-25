using System.Text.Json;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;

namespace FoodDiary.Modules.Fasting.Contracts.Telemetry.Commands.RecordFastingTelemetry;

public sealed record RecordFastingTelemetryCommand(
    string Category,
    string Name,
    string? Timestamp,
    JsonElement? Details) : ICommand<Result>;
