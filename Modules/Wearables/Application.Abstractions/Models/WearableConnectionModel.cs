using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Wearables.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Wearables.Application.Abstractions.Models;

public sealed record WearableConnectionModel(
    string Provider,
    string ExternalUserId,
    bool IsActive,
    DateTime? LastSyncedAtUtc,
    DateTime ConnectedAtUtc,
    string Revision) {
    // Sync and token refresh must not invalidate confirmation. A new connect request must.
    public static string ComputeRevision(WearableConnectionId id, int sourceRevision, string? lastConnectRequestId) {
        string identity = FormattableString.Invariant($"{id.Value:N}:{sourceRevision}:{lastConnectRequestId}");
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(identity)));
    }
}
