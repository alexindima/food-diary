using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.Extensions.Options;
using FoodDiary.Web.Api.Extensions;

namespace FoodDiary.Web.Api.Options;

public sealed class CorsOptionsSetup(IOptions<ApiCorsOptions> apiCorsOptions, IWebHostEnvironment? environment = null) : IConfigureOptions<CorsOptions> {
    public void Configure(CorsOptions options) {
        string[] origins = apiCorsOptions.Value.Origins;
        options.AddPolicy(ApiCompositionConstants.CorsPolicyName, policy => {
            policy
                .WithOrigins(origins)
                .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .WithHeaders("Content-Type", "Authorization", "Idempotency-Key", "X-Requested-With", "X-SignalR-User-Agent",
                    "X-FoodDiary-Client", "X-FoodDiary-Session", "X-FoodDiary-Context")
                .WithExposedHeaders("Location", "Retry-After", "Date")
                .AllowCredentials();
            if (environment?.IsDevelopment() == true) {
                policy.WithExposedHeaders(DevelopmentRuntimeHeadersMiddleware.BuildHeader, DevelopmentRuntimeHeadersMiddleware.InstanceHeader);
            }
        });
    }
}
