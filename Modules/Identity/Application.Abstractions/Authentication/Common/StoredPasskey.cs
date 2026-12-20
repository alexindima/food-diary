using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;

public sealed record StoredPasskey(
    Guid Id,
    UserId UserId,
    string CredentialId,
    byte[] PublicKey,
    uint SignatureCounter,
    string Name,
    DateTime CreatedAtUtc,
    DateTime? LastUsedAtUtc);
