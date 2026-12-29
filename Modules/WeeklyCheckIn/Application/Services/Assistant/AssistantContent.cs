using System.Text.Json;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

internal sealed class AssistantContent {
    public const string Notice = "nutrition-assistant-v2";
    public AssistantSettings Settings { get; set; } = new(0, Accepted: false, 0, IncludeGoals: false, MemoryEnabled: false, "off", "en");
    public string? NoticeVersion { get; set; }
    public DateTime? AcceptedAtUtc { get; set; }
    public DateTime? AiGrant { get; set; }
    public DateTime? HealthGrant { get; set; }
    public List<AssistantMessage> Messages { get; init; } = [];
    public List<AssistantMemory> Memories { get; init; } = [];
    public AssistantExperiment? Experiment { get; set; }
    public DateTime? SilencedUntilUtc { get; set; }
    public int ContextCount { get; set; }
    public string? LastFingerprint { get; set; }
    public Guid? LastOperation { get; set; }

    public static AssistantContent Load(string? document, UserAssistantAccess profile) => document is null
        ? new AssistantContent { Settings = new AssistantSettings(0, Accepted: false, 0, IncludeGoals: false, MemoryEnabled: false, "off", profile.Language is "ru" ? "ru" : "en") }
        : JsonSerializer.Deserialize<AssistantContent>(document)!;

    public bool Accepted(UserAssistantAccess user) => Settings.Accepted && NoticeVersion is Notice &&
        AcceptedAtUtc.HasValue && AiGrant.HasValue && HealthGrant.HasValue &&
        AiGrant == user.AiAcceptedAt && HealthGrant == user.HealthAcceptedAt;

    public void DiscardSuggestedReply() {
        if (Messages is [.., { SuggestedReply: not null } last]) {
            Messages[^1] = last with { SuggestedReply = null };
        }
    }

    public void ForgetContext() {
        ContextCount = 0;
        LastFingerprint = null;
        LastOperation = null;
        for (int index = 0; index < Messages.Count; index++) {
            Messages[index] = Messages[index] with { SuggestedMemory = null, SuggestedExperiment = null, Action = null, SuggestedReply = null };
        }
    }

    public void Save(AssistantConversation row, AssistantAllowance allowance) =>
        row.Replace(JsonSerializer.Serialize(this), JsonSerializer.Serialize(allowance));
}
