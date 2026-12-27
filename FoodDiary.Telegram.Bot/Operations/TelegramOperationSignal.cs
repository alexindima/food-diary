using System.Threading.Channels;

namespace FoodDiary.Telegram.Bot.Operations;

// A coalesced hint only. The API owns operation identity, leases and retry times.
public sealed class TelegramOperationSignal {
    private readonly Channel<bool> _work = Channel.CreateBounded<bool>(1);

    internal void Notify() => _work.Writer.TryWrite(item: true);

    // A discovery request will already see work registered before it starts.
    internal void ClearPending() => _work.Reader.TryRead(out _);

    internal async Task WaitAsync(TimeSpan interval, TimeProvider clock, CancellationToken cancellationToken) {
        using var timeout = new CancellationTokenSource(interval, clock);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeout.Token);
        try {
            await _work.Reader.ReadAsync(linked.Token);
        } catch (OperationCanceledException) when (timeout.IsCancellationRequested && !cancellationToken.IsCancellationRequested) {
            // Poll again after a missed signal or work registered by a different replica.
        }
    }
}
