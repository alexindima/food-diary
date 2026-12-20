namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public sealed record RegisteredPasskey(string CredentialId, byte[] PublicKey, uint Counter);
