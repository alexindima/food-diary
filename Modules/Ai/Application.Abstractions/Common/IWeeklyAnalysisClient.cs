namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public interface IWeeklyAnalysisClient {
    string WeeklyModel { get; }
    Task<WeeklyProviderResponse> CountWeeklyAsync(string system, string data, string schema, CancellationToken cancellationToken);
    Task<WeeklyProviderResponse> SendWeeklyAsync(string system, string data, string schema, CancellationToken cancellationToken);
}
