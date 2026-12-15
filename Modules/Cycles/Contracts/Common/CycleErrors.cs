using FoodDiary.Results;

namespace FoodDiary.Modules.Cycles.Contracts.Common;

public static class CycleErrors {
    public static Error ProfileAlreadyExists => new(
        "Cycle.ProfileAlreadyExists",
        "A cycle profile already exists. Reload it before updating settings.",
        Kind: ErrorKind.Conflict);

    public static Error FactorIdentityConflict() => new(
        "Cycle.FactorIdentityConflict",
        "A factor of this type already starts on this date.",
        Kind: ErrorKind.Conflict);

    public static Error NotFound(Guid id) => new(
        "Cycle.NotFound",
        $"Cycle with ID {id} was not found.",
        Kind: ErrorKind.NotFound);
}
