using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;

internal static class AdminMcpQaAccountMappings {
    internal static AdminMcpQaAccountModel ToMcpModel(this AdminMcpQaAccount account, AdminMcpOperationStatus status) =>
        new(account.OperationId, status, account.Email, account.UserId?.Value, account.ExpiresAtUtc, account.AppliedAtUtc);

    internal static AdminMcpQaAccountModel ToMcpModel(this AdminMcpQaAccountReadModel account, AdminMcpOperationStatus status) =>
        new(account.OperationId, status, account.Email, account.UserId?.Value, account.ExpiresAtUtc, account.AppliedAtUtc);
}
