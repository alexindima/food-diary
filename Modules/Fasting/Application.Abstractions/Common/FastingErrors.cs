using FoodDiary.Results;

namespace FoodDiary.Modules.Fasting.Application.Abstractions.Common;

public static class FastingErrors {
    public static Error InvalidStartTime => new(
        "Fasting.InvalidStartTime",
        "Choose an instant today or yesterday within the past 48 hours.",
        Kind: ErrorKind.Validation);

    public static Error StartTimeOverlap => new(
        "Fasting.StartTimeOverlap",
        "The start time overlaps a previous fasting session.",
        Kind: ErrorKind.Conflict);

    public static Error AlreadyActive => new(
        "Fasting.AlreadyActive",
        "A fasting session is already active.",
        Kind: ErrorKind.Conflict);

    public static Error NoActiveSession => new(
        "Fasting.NoActiveSession",
        "No active fasting session found.",
        Kind: ErrorKind.NotFound);

    public static Error SessionChanged => new(
        "Fasting.SessionChanged",
        "The active fasting session has changed.",
        Kind: ErrorKind.Conflict);

    public static Error InvalidProtocol => new(
        "Fasting.InvalidProtocol",
        "Invalid fasting protocol.",
        Kind: ErrorKind.Validation);

    public static Error InvalidCyclicAction(string message) => new(
        "Fasting.InvalidCyclicAction",
        message,
        Kind: ErrorKind.Validation);
}
