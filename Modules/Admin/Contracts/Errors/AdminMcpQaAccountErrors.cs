using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Errors;

public static class AdminMcpQaAccountErrors {
    public static Error CapacityReached => new("AdminMcp.QaAccountCapacityReached",
        "All synthetic QA account slots are occupied. Existing accounts follow the usual deletion and retention process.", Kind: ErrorKind.Conflict);
}
