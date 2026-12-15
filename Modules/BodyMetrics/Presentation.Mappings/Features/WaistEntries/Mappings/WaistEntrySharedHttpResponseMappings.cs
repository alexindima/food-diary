using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Presentation.Contracts.Features.WaistEntries.Responses;

namespace FoodDiary.Modules.BodyMetrics.Presentation.Mappings.Features.WaistEntries.Mappings;

public static class WaistEntrySharedHttpResponseMappings {
    extension(WaistEntryModel model) {
        public WaistEntryHttpResponse ToHttpResponse() {
            return new WaistEntryHttpResponse(model.Id, model.UserId, model.Date, model.CircumferenceCm, model.Revision);
        }
    }

    extension(WaistEntrySummaryModel model) {
        public WaistEntrySummaryHttpResponse ToHttpResponse() {
            return new WaistEntrySummaryHttpResponse(model.StartDate, model.EndDate, model.AverageCircumferenceCm);
        }
    }
}
