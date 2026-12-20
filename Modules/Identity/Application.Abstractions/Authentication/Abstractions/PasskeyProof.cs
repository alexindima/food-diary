namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public sealed record PasskeyProof(string Origin, string State, string CredentialJson);
