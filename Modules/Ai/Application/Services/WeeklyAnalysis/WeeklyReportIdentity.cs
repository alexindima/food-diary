using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal static class WeeklyReportIdentity {
    internal static string RequestId(Guid owner, Guid reportId, int attempt) {
        string identity = string.Create(CultureInfo.InvariantCulture, $"{WeeklyReportFormat.Operation}:v1:{owner:N}:{reportId:N}:{attempt}");
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(identity)));
    }
}
