using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminUserDetailReader {
    Task<AdminUserDetail?> GetAsync(UserId userId, DateTime nowUtc, CancellationToken cancellationToken);
}
