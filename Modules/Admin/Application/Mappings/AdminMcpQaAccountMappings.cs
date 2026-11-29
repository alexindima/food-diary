using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Mappings;

internal static class AdminMcpQaAccountMappings {
    internal static AdminMcpQaAccountModel ToMcpModel(this AdminMcpQaAccount account, DateTimeOffset now) =>
        ToMcpModel(account.OperationId, account.Email, account.UserId, account.ExpiresAtUtc, account.AppliedAtUtc, now);

    internal static AdminMcpQaAccountModel ToMcpModel(this AdminMcpQaAccountReadModel account, DateTimeOffset now) =>
        ToMcpModel(account.OperationId, account.Email, account.UserId, account.ExpiresAtUtc, account.AppliedAtUtc, now);

    private static AdminMcpQaAccountModel ToMcpModel(Guid operationId, string email, UserId? userId,
        DateTimeOffset expiresAtUtc, DateTimeOffset? appliedAtUtc, DateTimeOffset now) {
        AdminMcpOperationStatus status = userId switch {
            not null => AdminMcpOperationStatus.Applied,
            _ when expiresAtUtc > now => AdminMcpOperationStatus.Pending,
            _ => AdminMcpOperationStatus.Expired,
        };
        return new AdminMcpQaAccountModel(operationId, status, email, userId?.Value, expiresAtUtc, appliedAtUtc);
    }
}
