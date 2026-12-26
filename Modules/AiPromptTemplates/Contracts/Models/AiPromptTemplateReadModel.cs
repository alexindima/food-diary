using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Models;

[ExcludeFromCodeCoverage]
public sealed record AiPromptTemplateReadModel(
    Guid Id,
    string Key,
    string Locale,
    string PromptText,
    int Version,
    bool IsActive,
    DateTime CreatedOnUtc,
    DateTime? ModifiedOnUtc) {
    // Version tracks text only. Commit happens after mapping, so use a snapshot token
    // that also covers activation and round-trips at PostgreSQL microsecond precision.
    public string Revision {
        get {
            long micros = (ModifiedOnUtc ?? CreatedOnUtc).Ticks / TimeSpan.TicksPerMicrosecond;
            string content = string.Create(CultureInfo.InvariantCulture, $"{Id:N}:{Version}:{IsActive}:{micros}:{PromptText}");
            return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(content)));
        }
    }
}
