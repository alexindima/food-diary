using System.Globalization;
using FoodDiary.Results;

namespace FoodDiary.Modules.BodyMetrics.Application.Abstractions.WaistEntries.Common;

public static class WaistEntryErrors {
    public static Error NotFound(Guid id) => new(
        "WaistEntry.NotFound",
        $"Waist entry with ID {id} was not found.",
        Kind: ErrorKind.NotFound);

    public static Error NotAccessible(Guid id) => new(
        "WaistEntry.NotAccessible",
        $"Waist entry with ID {id} was not found or is not accessible.",
        Kind: ErrorKind.NotFound);

    public static Error Changed => new(
        "WaistEntry.Changed",
        "The waist entry has changed. Reload it before trying again.",
        Kind: ErrorKind.Conflict);

    public static Error AlreadyExists(DateTime date) => new(
        "WaistEntry.AlreadyExists",
        string.Create(CultureInfo.InvariantCulture, $"Waist entry for {date:yyyy-MM-dd} already exists."),
        Kind: ErrorKind.Conflict);
}
