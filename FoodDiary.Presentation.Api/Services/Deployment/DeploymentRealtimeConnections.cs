using Microsoft.AspNetCore.Connections.Features;

namespace FoodDiary.Presentation.Api.Services.Deployment;

/// <summary>Owns only this API process's real-time transports, never ordinary HTTP requests.</summary>
public sealed class DeploymentRealtimeConnections {
    private readonly Lock _gate = new();
    private readonly Dictionary<long, IConnectionLifetimeNotificationFeature?> _connections = [];
    private long _nextId;
    private bool _draining;

    public bool IsDraining {
        get {
            lock (_gate) {
                return _draining;
            }
        }
    }

    public IDisposable Track(IConnectionLifetimeNotificationFeature? connection) {
        long id;
        bool close;
        lock (_gate) {
            id = ++_nextId;
            _connections.Add(id, connection);
            close = _draining;
        }
        if (close) {
            RequestClose(connection);
        }
        return new Registration(this, id);
    }

    public DeploymentRealtimeDrainState SetDraining(bool enabled) {
        IConnectionLifetimeNotificationFeature?[] snapshot;
        lock (_gate) {
            _draining = enabled;
            snapshot = enabled ? [.. _connections.Values] : [];
        }
        // RequestClose permits SignalR reconnect. HubCallerContext.Abort would
        // deliberately send a terminal close and stop the client's retry policy.
        foreach (IConnectionLifetimeNotificationFeature? connection in snapshot) {
            RequestClose(connection);
        }
        return new DeploymentRealtimeDrainState(enabled,
            snapshot.Count(connection => connection is not null), snapshot.Count(connection => connection is null));
    }

    private static void RequestClose(IConnectionLifetimeNotificationFeature? connection) {
        try {
            connection?.RequestClose();
        } catch (ObjectDisposedException) {
            // An ordinary disconnect can finish between the snapshot and close.
        }
    }

    private void Remove(long id) {
        lock (_gate) {
            _connections.Remove(id);
        }
    }

    private sealed class Registration(DeploymentRealtimeConnections owner, long id) : IDisposable {
        public void Dispose() => owner.Remove(id);
    }
}
