using FoodDiary.Modules.Admin.Application.Abstractions.Models;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminUserPageReader {
    Task<AdminUserPage> GetPageAsync(AdminUserPageRequest request, CancellationToken cancellationToken);
}
