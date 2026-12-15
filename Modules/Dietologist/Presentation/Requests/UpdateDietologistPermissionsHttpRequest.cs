using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record UpdateDietologistPermissionsHttpRequest(
    [Required] DietologistPermissionsHttpRequest Permissions,
    [Required] DietologistPermissionsHttpRequest ExpectedPermissions);
