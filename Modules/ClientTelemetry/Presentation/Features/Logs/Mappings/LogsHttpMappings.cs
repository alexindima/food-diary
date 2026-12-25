using FoodDiary.Modules.Fasting.Contracts.Telemetry.Commands.RecordFastingTelemetry;
using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Requests;

namespace FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Mappings;

public static class LogsHttpMappings {
    extension(ClientTelemetryLogHttpRequest request) {
        public RecordFastingTelemetryCommand ToFastingTelemetryCommand() {
            return new RecordFastingTelemetryCommand(
                request.Category,
                request.Name,
                request.Timestamp,
                request.Details);
        }
    }
}
