using System.Buffers;
using System.Buffers.Text;
using System.Security.Cryptography;

namespace FoodDiary.Modules.Notifications.Domain.ValueObjects;

public static class WebPushSubscriptionKeys {
    public static bool IsValid(string? p256Dh, string? auth) => IsValidAuth(auth) && IsValidPublicKey(p256Dh);

    public static bool IsValidAuth(string? auth) => TryDecode(auth, stackalloc byte[16]);

    public static bool IsValidPublicKey(string? p256Dh) {
        Span<byte> point = stackalloc byte[65];
        if (!TryDecode(p256Dh, point) || point[0] != 4) {
            return false;
        }

        // A correctly encoded, uncompressed point can still be outside P-256.
        try {
            using var key = ECDiffieHellman.Create(new ECParameters {
                Curve = ECCurve.NamedCurves.nistP256,
                Q = new ECPoint { X = point[1..33].ToArray(), Y = point[33..].ToArray() },
            });
            return true;
        } catch (Exception exception) when (exception is CryptographicException or ArgumentException or
            PlatformNotSupportedException { InnerException: CryptographicException }) {
            // Windows CNG can wrap rejection of a malformed point during parameter import.
            return false;
        }
    }

    private static bool TryDecode(string? value, Span<byte> bytes) =>
        value is { Length: > 0 and <= 88 } &&
        Base64Url.DecodeFromChars(value, bytes, out int consumed, out int written, isFinalBlock: true) == OperationStatus.Done &&
        consumed == value.Length && written == bytes.Length &&
        string.Equals(Base64Url.EncodeToString(bytes), value.TrimEnd('='), StringComparison.Ordinal);
}
