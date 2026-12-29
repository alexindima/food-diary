namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

public sealed class AssistantOptions {
    public bool Enabled { get; init; }
    public Guid[] PilotUsers { get; init; } = [];
    public bool DiaryEnabled { get; init; }
    public bool MemoryEnabled { get; init; }
    public bool ActionsEnabled { get; init; }
    public bool InitiativesEnabled { get; init; }
    public int WeeklyReplies { get; init; } = 70;
    public int DailyReplies { get; init; } = 40;
    public int TrialReplies { get; init; } = 30;
    public int TrialDailyReplies { get; init; } = 15;
    public long MonthlyChatMicrousd { get; init; } = 1_100_000;
    public long TrialChatMicrousd { get; init; } = 80_000;

    public bool Includes(Guid user) => Enabled && user != Guid.Empty && PilotUsers.Contains(user);
}
