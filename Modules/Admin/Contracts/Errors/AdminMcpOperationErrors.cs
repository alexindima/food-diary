using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Errors;

public static class AdminMcpOperationErrors {
    public static Error NotFound => new("AdminMcp.OperationNotFound", "The operation was not found.", Kind: ErrorKind.NotFound);

    public static Error InvalidActor => new("AdminMcp.InvalidActor", "An authenticated operator is required.", Kind: ErrorKind.Forbidden);
}
