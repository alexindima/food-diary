using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public static class DietologistErrors {
    public static Error MealDoesNotMatchTask => new(
        "Dietologist.MealDoesNotMatchTask",
        "Choose an entry matching the task's meal type, local date and photo requirement.",
        Kind: ErrorKind.Validation);

    public static Error TaskStatusChanged => new(
        "Dietologist.TaskStatusChanged",
        "The task status or linked meal changed. Reload before trying again.",
        Kind: ErrorKind.Conflict);

    public static Error InvalidTaskDeadline => new(
        "Dietologist.InvalidTaskDeadline",
        "The deadline cannot be resolved in the client's calendar.",
        Kind: ErrorKind.Validation);

    public static Error BulkContentConflict => new(
        "Dietologist.BulkContentConflict",
        "The idempotency key was already used with different recommendation text.",
        Kind: ErrorKind.Conflict);

    public static Error RelationshipChanged => new(
        "Dietologist.RelationshipChanged",
        "The relationship or its permissions changed. Reload before trying again.",
        Kind: ErrorKind.Conflict);

    public static Error InvitationNotFound => new(
        "Dietologist.InvitationNotFound",
        "Dietologist invitation was not found.",
        Kind: ErrorKind.NotFound);

    public static Error InvitationExpired => new(
        "Dietologist.InvitationExpired",
        "Dietologist invitation has expired.",
        Kind: ErrorKind.Validation);

    public static Error InvitationInvalidToken => new(
        "Dietologist.InvitationInvalidToken",
        "Invitation token is invalid.",
        Kind: ErrorKind.Unauthorized);

    public static Error AlreadyHasDietologist => new(
        "Dietologist.AlreadyHasDietologist",
        "You already have an active dietologist.",
        Kind: ErrorKind.Conflict);

    public static Error PendingInvitationExists => new(
        "Dietologist.PendingInvitationExists",
        "A pending invitation already exists.",
        Kind: ErrorKind.Conflict);

    public static Error CannotInviteSelf => new(
        "Dietologist.CannotInviteSelf",
        "You cannot invite yourself as a dietologist.",
        Kind: ErrorKind.Validation);

    public static Error AccessDenied => new(
        "Dietologist.AccessDenied",
        "You do not have access to this client's data.",
        Kind: ErrorKind.Forbidden);

    public static Error PermissionDenied => new(
        "Dietologist.PermissionDenied",
        "The client has not shared this data category.",
        Kind: ErrorKind.Forbidden);

    public static Error NoActiveRelationship => new(
        "Dietologist.NoActiveRelationship",
        "No active dietologist relationship found.",
        Kind: ErrorKind.NotFound);
}
