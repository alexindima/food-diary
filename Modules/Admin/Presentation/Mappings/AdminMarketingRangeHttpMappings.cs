using FoodDiary.Modules.Marketing.Contracts.Models;
using FoodDiary.Modules.Marketing.Contracts.Queries.GetMarketingAttributionRange;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Admin.Presentation.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

public static class AdminMarketingRangeHttpMappings {
    public static GetMarketingAttributionRangeQuery ToQuery(this GetMarketingAttributionRangeHttpQuery query) =>
        new(query.FromUtc, query.ToUtc, query.Page, query.Limit, query.EventType, query.Channel, query.Search, query.Sort);

    public static MarketingAttributionRangeHttpResponse ToHttpResponse(this MarketingAttributionRangeModel result) =>
        new(result.FromUtc, result.ToUtc, result.PreviousFromUtc, result.Current.ToHttpResponse(), result.Previous.ToHttpResponse(),
            result.ByDay.Select(item => new MarketingAttributionDayHttpResponse(item.Date, item.Visits, item.Signups, item.PremiumStarts)).ToList(), result.EventTotal);
}
