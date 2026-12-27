using System.Diagnostics;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

// EF command interceptors do not observe direct Npgsql calls such as the commit-verification SELECT.
// Enable command tracing, but only capture commands executed through this test's own data source.
[ExcludeFromCodeCoverage]
internal sealed class NpgsqlCommandCapture : IAsyncDisposable {
    private readonly ActivityListener _listener = new() {
        ShouldListenTo = static source => string.Equals(source.Name, "Npgsql", StringComparison.Ordinal),
        Sample = static (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllData,
    };

    public NpgsqlCommandCapture(string connectionString) {
        var builder = new NpgsqlDataSourceBuilder(connectionString);
        builder.ConfigureTracing(tracing => {
            tracing.ConfigureCommandEnrichmentCallback((_, command) => Commands.Add(command.CommandText));
            tracing.ConfigureBatchEnrichmentCallback((_, batch) => {
                foreach (NpgsqlBatchCommand command in batch.BatchCommands) {
                    Commands.Add(command.CommandText);
                }
            });
        });
        DataSource = builder.Build();
        ActivitySource.AddActivityListener(_listener);
    }

    public NpgsqlDataSource DataSource { get; }
    public List<string> Commands { get; } = [];

    public async ValueTask DisposeAsync() {
        _listener.Dispose();
        await DataSource.DisposeAsync();
    }
}
