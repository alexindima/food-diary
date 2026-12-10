using FoodDiary.Presentation.Api.Services.Deployment;
using Microsoft.AspNetCore.Connections.Features;
using Microsoft.AspNetCore.SignalR;

namespace FoodDiary.Presentation.Api.Filters;

public sealed class DeploymentRealtimeHubFilter(DeploymentRealtimeConnections connections) : IHubFilter {
    private static readonly object RegistrationKey = new();

    public async Task OnConnectedAsync(HubLifetimeContext context, Func<HubLifetimeContext, Task> next) {
        context.Context.Items[RegistrationKey] = connections.Track(
            context.Context.Features.Get<IConnectionLifetimeNotificationFeature>());
        try {
            await next(context);
        } catch {
            Remove(context.Context);
            throw;
        }
    }

    public async Task OnDisconnectedAsync(HubLifetimeContext context, Exception? exception, Func<HubLifetimeContext, Exception?, Task> next) {
        Remove(context.Context);
        await next(context, exception);
    }

    private static void Remove(HubCallerContext context) {
        if (context.Items.Remove(RegistrationKey, out object? value) && value is IDisposable registration) {
            registration.Dispose();
        }
    }
}
