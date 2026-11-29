using FoodDiary.Modules.Admin.Application.Common;
using FoodDiary.Modules.Admin.Infrastructure.Integrations;
using FoodDiary.Web.Api.Options;

namespace FoodDiary.Web.Api.Extensions;

internal static class AdminDashboardSmokeExtensions {
    extension(IServiceCollection services) {
        public IServiceCollection AddAdminDashboardSmoke(IConfiguration configuration, Guid operatorUserId, Uri webOrigin, bool development) {
            AdminDashboardSmokeOptions? options = configuration.GetSection(AdminDashboardSmokeOptions.SectionName).Get<AdminDashboardSmokeOptions>();
            if (options?.Enabled != true) {
                return services;
            }
            if (options.UserId == Guid.Empty || options.UserId == operatorUserId) {
                throw new InvalidOperationException("AdminMcp dashboard smoke requires a dedicated account distinct from the operator.");
            }
            if (!McpOAuthServerSettings.IsWebUri(webOrigin, development) || webOrigin.AbsolutePath is not "/") {
                throw new InvalidOperationException("AdminMcp dashboard smoke requires a valid main web origin.");
            }
            (string email, string password) = options.ReadCredentials();
            return services.AddSingleton<IAdminDashboardSmokeProbe>(provider =>
                new AdminDashboardSmokeProbe(webOrigin, options.UserId, email, password, provider.GetRequiredService<TimeProvider>()));
        }
    }
}
