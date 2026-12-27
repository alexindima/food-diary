using Microsoft.AspNetCore.DataProtection;

namespace FoodDiary.Modules.Export.Infrastructure.Services;

public sealed class InMemoryCycleExportCodeStore(IDataProtectionProvider protection, TimeProvider clock)
    : CycleExportCodeStore(protection, clock) {
    private const int MaxUsers = 4096;
    private readonly Lock _gate = new();
    private readonly Dictionary<Guid, State> _states = [];

    private protected override Task<bool> UpdateAsync(
        Guid userId, Func<State?, (State? Next, bool Accepted)> update, CancellationToken cancellationToken) {
        lock (_gate) {
            cancellationToken.ThrowIfCancellationRequested();
            _states.TryGetValue(userId, out State? current);
            (State? next, bool accepted) = update(current);
            if (next is null) {
                return Task.FromResult(false);
            }

            if (current is null && _states.Count >= MaxUsers) {
                DateTimeOffset cutoff = UtcNow - SendWindow;
                foreach ((Guid id, State state) in _states) {
                    if (state.Sends[^1] <= cutoff) {
                        _states.Remove(id);
                    }
                }

                // Never make room by evicting another user's live rate limit.
                if (_states.Count >= MaxUsers) {
                    return Task.FromResult(false);
                }
            }

            _states[userId] = next;
            return Task.FromResult(accepted);
        }
    }
}
