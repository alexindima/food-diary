using System.Security.Claims;

namespace FoodDiary.Modules.Identity.Contracts.Authentication.Common;

public interface IAdminMcpAuthorization {
    Task<Guid?> GetCurrentOperatorAsync(ClaimsPrincipal principal, CancellationToken cancellationToken);
}
