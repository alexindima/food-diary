using System.Buffers.Binary;
using System.Security.Cryptography;

namespace FoodDiary.Modules.BodyMetrics.Contracts;

internal static class MeasurementRevision {
    // A calendar label can be UTC at write time and Unspecified on a PostgreSQL date read.
    public static string Compute(Guid id, DateTime date, double measurement) {
        Span<byte> snapshot = stackalloc byte[16 + sizeof(int) + sizeof(double)];
        id.TryWriteBytes(snapshot);
        BinaryPrimitives.WriteInt32LittleEndian(snapshot[16..], DateOnly.FromDateTime(date).DayNumber);
        BinaryPrimitives.WriteDoubleLittleEndian(snapshot[20..], measurement);
        return Convert.ToHexStringLower(SHA256.HashData(snapshot));
    }
}
