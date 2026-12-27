using System.Runtime.InteropServices;

namespace FoodDiary.Outbox.Infrastructure.Persistence;

// A snapshot with no timestamp means the queue had no pending messages, so another MIN is unnecessary.
[StructLayout(LayoutKind.Auto)]
internal readonly record struct OutboxPendingSnapshot(DateTime? OldestCreatedOnUtc);
