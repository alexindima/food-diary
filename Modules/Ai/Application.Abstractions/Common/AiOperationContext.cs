namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

/// <summary>Correlation across quota checks, token counting and HTTP attempts. Never use caller request IDs.</summary>
public sealed class AiOperationContext : IDisposable {
    private static readonly AsyncLocal<AiOperationContext?> Active = new();
    private readonly AiOperationContext? _previous = Active.Value;

    public AiOperationContext(Guid? reportId = null, int attempt = 1) {
        Id = reportId ?? Guid.NewGuid();
        Attempt = attempt;
        Active.Value = this;
    }

    public static AiOperationContext? Current => Active.Value;
    public Guid Id { get; }
    public int Attempt { get; }
    public bool Trial { get; set; }
    public string Outcome { get; set; } = "failure";

    public void Dispose() => Active.Value = _previous;
}
