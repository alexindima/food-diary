namespace FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;

public sealed record RecipeAudio(byte[] Wav, double DurationSeconds, string? SourceUrl);
