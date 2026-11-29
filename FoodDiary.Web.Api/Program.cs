using System.Diagnostics.CodeAnalysis;
using FoodDiary.Web.Api.Extensions;
using FoodDiary.Modules.Users.Presentation.Development;

WebApplicationBuilder builder = WebApplication.CreateBuilder(args);
builder.Configuration.AddTaskConfiguration(
    builder.Environment,
    Environment.GetEnvironmentVariable("FOODDIARY_TASK_CONFIG"));

builder.WebHost.ConfigureKestrel(options => {
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 1024 * 1024; // 1 MB by default; larger endpoints opt in explicitly.
});

builder.Services.AddApiServices(builder.Configuration, builder.Environment);
if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("FOODDIARY_TASK_CONFIG"))) {
    builder.Services.AddTaskOutboundGuard();
}

WebApplication app = builder.Build();
if (await app.TryRunOwnedFixtureCleanupAsync(args)) {
    return;
}
app.UseApiPipeline();

await app.InitializeRecipePluginAsync(app.Lifetime.ApplicationStopping);
await app.InitializeAdminMcpOAuthAsync(app.Lifetime.ApplicationStopping);
await app.RunAsync();

[ExcludeFromCodeCoverage]
public partial class Program;
