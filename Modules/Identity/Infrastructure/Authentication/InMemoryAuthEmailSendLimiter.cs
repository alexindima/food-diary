using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

namespace FoodDiary.Modules.Identity.Infrastructure.Authentication;

public sealed class InMemoryAuthEmailSendLimiter(TimeProvider timeProvider) : IAuthEmailSendLimiter {
    private const int MaximumTrackedEmailsPerPurpose = 10_000;
    private readonly Lock _gate = new();
    private readonly Dictionary<AuthEmailPurpose, Dictionary<string, List<DateTimeOffset>>> _byPurpose =
        Enum.GetValues<AuthEmailPurpose>().ToDictionary(purpose => purpose, _ => new Dictionary<string, List<DateTimeOffset>>(StringComparer.Ordinal));
    private DateTimeOffset _nextCleanup;

    public Task<bool> TryAcquireAsync(string email, AuthEmailPurpose purpose, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        string key = AuthEmailSendPolicy.Key(email, purpose);
        lock (_gate) {
            DateTimeOffset now = timeProvider.GetUtcNow();
            DateTimeOffset cutoff = now.AddMilliseconds(-AuthEmailSendPolicy.WindowMilliseconds);
            if (now >= _nextCleanup) {
                foreach (Dictionary<string, List<DateTimeOffset>> entries in _byPurpose.Values) {
                    foreach ((string address, List<DateTimeOffset> history) in entries) {
                        if (history[^1] <= cutoff) {
                            entries.Remove(address);
                        }
                    }
                }
                _nextCleanup = now.AddMinutes(1);
            }

            Dictionary<string, List<DateTimeOffset>> addresses = _byPurpose[purpose];
            if (!addresses.TryGetValue(key, out List<DateTimeOffset>? sends)) {
                if (addresses.Count >= MaximumTrackedEmailsPerPurpose) {
                    return Task.FromResult(false);
                }
                sends = [with(AuthEmailSendPolicy.MaximumSends)];
                addresses.Add(key, sends);
            }

            while (sends.Count > 0 && sends[0] <= cutoff) {
                sends.RemoveAt(0);
            }
            if (sends.Count >= AuthEmailSendPolicy.MaximumSends ||
                (sends.Count > 0 && sends[^1].AddMilliseconds(AuthEmailSendPolicy.MinimumIntervalMilliseconds) > now)) {
                return Task.FromResult(false);
            }
            sends.Add(now);
            return Task.FromResult(true);
        }
    }
}
