namespace FoodDiary.MailRelay.Infrastructure.Services;

// Both SMTP transports acknowledge acceptance as soon as SendAsync succeeds.
// A QUIT or disposal failure must not turn that outcome into a retry.
internal sealed class SmtpDeliverySession(IDisposable client, ILogger? logger) : IAsyncDisposable {
    private bool _accepted;

    public async Task SendAsync(
        Func<CancellationToken, Task> send,
        Func<CancellationToken, Task> disconnect,
        CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        await send(cancellationToken);
        _accepted = true;

        try {
            using var cleanup = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            cleanup.CancelAfter(TimeSpan.FromSeconds(2));
            await disconnect(cleanup.Token);
        } catch (Exception error) {
            LogCleanupFailure(error);
        }
    }

    public async ValueTask DisposeAsync() {
        try {
            if (client is IAsyncDisposable asyncClient) {
                await asyncClient.DisposeAsync();
            } else {
                client.Dispose();
            }
        } catch (Exception error) when (_accepted) {
            LogCleanupFailure(error);
        }
    }

    private void LogCleanupFailure(Exception error) =>
        logger?.LogWarning("SMTP cleanup failed after message acceptance. ErrorType={ErrorType}", error.GetType().Name);
}
