using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

public sealed class AssistantReader(ICurrentUserAccessService accounts, IUserAssistantAccess profiles, IAssistantReader store,
    AssistantOptions options, TimeProvider clock, ISender sender) {
    public async Task<Result<AssistantAvailability>> AvailabilityAsync(Guid? userId, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(userId, accounts, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<AssistantAvailability>(owner.Error);
        }
        if (!await AssistantFeature.IsEnabledAsync(sender, owner.Value.Value, cancellationToken)) {
            return Result.Success(new AssistantAvailability(Enabled: false, ConsentAccepted: null));
        }
        UserAssistantAccess? profile = await profiles.ReadAsync(owner.Value, cancellationToken);
        if (profile is null) {
            return Result.Success(new AssistantAvailability(Enabled: true, ConsentAccepted: null));
        }
        string? consent = await store.ReadConsentAsync(owner.Value, cancellationToken);
        return Result.Success(new AssistantAvailability(Enabled: true, AssistantContent.Load(consent, profile).Accepted(profile)));
    }

    public async Task<Result<AssistantState>> ReadAsync(Guid? userId, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(userId, accounts, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<AssistantState>(owner.Error);
        }
        if (!await AssistantFeature.IsEnabledAsync(sender, owner.Value.Value, cancellationToken)) {
            return Result.Failure<AssistantState>(AssistantErrors.Denied);
        }
        UserAssistantAccess? profile = await profiles.ReadAsync(owner.Value, cancellationToken);
        if (profile is null) {
            return Result.Failure<AssistantState>(AssistantErrors.Denied);
        }
        AssistantReadRow? row = await store.ReadAsync(owner.Value, cancellationToken);
        return Result.Success(Project(row, profile));
    }

    internal AssistantState Project(AssistantConversation row, UserAssistantAccess profile) =>
        Project(new AssistantReadRow(row.Revision, row.Content, row.Allowance), profile);

    private AssistantState Project(AssistantReadRow? row, UserAssistantAccess profile) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        var content = AssistantContent.Load(row?.Content, profile);
        var quota = AssistantAllowance.Load(row?.Allowance);
        quota.Refresh(profile, options, now);
        long revision = row?.Revision ?? 0;
        AssistantSettings settings = content.Settings with { Revision = revision, Accepted = content.Accepted(profile) };
        bool paid = profile.Eligible(now);
        int remaining = paid ? quota.Remaining(options) : 0;
        int daily = paid ? quota.Daily(options) : 0;
        string? initiative = daily > 0 && settings.Accepted && options.InitiativesEnabled
            ? Initiative(content, AssistantAllowance.Zone(profile), now) : null;
        if (!paid || !settings.Accepted || content.ContextCount == 0 || initiative is not null ||
            (!options.DiaryEnabled && (settings.DiaryDays > 0 || settings.IncludeGoals)) ||
            (!options.MemoryEnabled && settings.MemoryEnabled)) {
            content.DiscardSuggestedReply();
        }
        bool visible = profile.HealthAcceptedAt.HasValue;
        return new AssistantState(Enabled: true, paid, revision, settings, remaining, daily,
            quota.ResetsAt(options),
            visible ? content.Messages : [], visible ? content.Memories : [], visible ? content.Experiment : null, initiative,
            options.DiaryEnabled, options.MemoryEnabled, options.InitiativesEnabled, options.ActionsEnabled);
    }

    private static string? Initiative(AssistantContent content, TimeZoneInfo zone, DateTime now) {
        AssistantSettings settings = content.Settings;
        DateTime local = TimeZoneInfo.ConvertTimeFromUtc(now, zone);
        if (settings.InitiativeMode is "off" || content.SilencedUntilUtc > now || local.Hour is < 9 or >= 20 ||
            content.Messages.LastOrDefault()?.CreatedAtUtc > now.AddHours(-72)) {
            return null;
        }
        bool ru = settings.Language is "ru";
        var today = DateOnly.FromDateTime(local);
        if (settings.MemoryEnabled && content.Experiment is { Feedback: null } step &&
            (today == step.DueDate || (settings.InitiativeMode is "gentle" && today == step.DueDate.AddDays(3)))) {
            return ru ? "Удалось попробовать выбранный шаг? Что оказалось удобным?" : "Did you get to try your idea? What worked for you?";
        }
        if (local.DayOfWeek != DayOfWeek.Monday || content.Messages.Count == 0) {
            return null;
        }
        return ru ? "Обсудим, что помогало вам на прошлой неделе?" : "Would you like to discuss what worked last week?";
    }
}
