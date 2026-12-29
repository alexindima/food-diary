using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateAssistantReply;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ChangeAssistantSettings;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ManageAssistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Results;
using ActionModel = FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant.AssistantAction;
using IngredientModel = FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant.AssistantIngredient;
using PlanMealModel = FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant.AssistantPlanMeal;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

public sealed class AssistantService(ICurrentUserAccessService accounts, IUserAssistantAccess profiles,
    IAssistantStore store, AssistantReader reader, AssistantContextBuilder context, ISender sender,
    AssistantOptions options, TimeProvider clock) {
    private static bool ValidDays(int days) => days is 0 or 1 or 7 or 28;

    private async Task<Result<UserId>> OwnerAsync(Guid? id, CancellationToken token) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(id, accounts, token);
        return user.IsSuccess && !await AssistantFeature.IsEnabledAsync(sender, user.Value.Value, token)
            ? Result.Failure<UserId>(AssistantErrors.Denied) : user;
    }

    public Task<Result<AssistantState>> ConfigureAsync(ChangeAssistantSettingsCommand request, CancellationToken cancellationToken) =>
        request.Settings.Accepted && request.NoticeVersion is not AssistantContent.Notice
            ? Task.FromResult(Result.Failure<AssistantState>(AssistantErrors.Denied))
            : ChangeAsync(request.UserId, request.Settings.Revision, request.Settings, action: null, cancellationToken);

    public Task<Result<AssistantState>> ManageAsync(ManageAssistantCommand request, CancellationToken cancellationToken) =>
        ChangeAsync(request.UserId, request.Revision, settings: null, request, cancellationToken);

    private async Task<Result<AssistantState>> ChangeAsync(Guid? id, long revision, AssistantSettings? settings,
        ManageAssistantCommand? action, CancellationToken cancellationToken) {
        Result<UserId> owner = await OwnerAsync(id, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<AssistantState>(owner.Error);
        }
        return await store.ExecuteAsync(async token => {
            UserAssistantAccess? user = await profiles.LockAsync(owner.Value, token);
            if (user is null) {
                return Result.Failure<AssistantState>(AssistantErrors.Denied);
            }
            AssistantConversation? saved = await store.LoadAsync(owner.Value, token);
            if (revision != (saved?.Revision ?? 0)) {
                return Result.Failure<AssistantState>(AssistantErrors.Conflict);
            }
            DateTime now = clock.GetUtcNow().UtcDateTime;
            var content = AssistantContent.Load(saved?.Content, user);
            var quota = AssistantAllowance.Load(saved?.Allowance);
            if (settings is not null) {
                if (!ValidDays(settings.DiaryDays) || settings.Language is not ("ru" or "en") ||
                    settings.InitiativeMode is not ("off" or "weekly" or "gentle")) {
                    return Result.Failure<AssistantState>(AssistantErrors.Invalid);
                }
                if (settings.Accepted && (!user.Eligible(now) ||
                    (!options.DiaryEnabled && (settings.DiaryDays > 0 || settings.IncludeGoals)) ||
                    (!options.MemoryEnabled && settings.MemoryEnabled) ||
                    (!options.InitiativesEnabled && settings.InitiativeMode is not "off"))) {
                    return Result.Failure<AssistantState>(AssistantErrors.Denied);
                }
                content.Settings = settings.Accepted ? settings :
                    new AssistantSettings(0, Accepted: false, 0, IncludeGoals: false, MemoryEnabled: false, "off", settings.Language);
                content.NoticeVersion = settings.Accepted ? AssistantContent.Notice : null;
                content.AcceptedAtUtc = settings.Accepted ? now : null;
                content.AiGrant = settings.Accepted ? user.AiAcceptedAt : null;
                content.HealthGrant = settings.Accepted ? user.HealthAcceptedAt : null;
                content.ForgetContext();
            } else if (action?.Kind is "eraseAll") {
                content = new AssistantContent();
            } else {
                Error? error = Manage(content, action!, user, now);
                if (error is not null) {
                    return Result.Failure<AssistantState>(error);
                }
            }
            // Changes fence any in-flight reply. Its independent receipt still settles the reserved cost.
            quota.Pending = null;
            AssistantConversation row = saved ?? new AssistantConversation(owner.Value);
            content.Save(row, quota);
            if (saved is null) {
                store.Add(row);
            }
            return Result.Success(reader.Project(row, user));
        }, cancellationToken);
    }

    private Error? Manage(AssistantContent content, ManageAssistantCommand action, UserAssistantAccess user, DateTime now) {
        string? text = action.Text?.Trim();
        bool writeMemory = options.MemoryEnabled && content.Accepted(user) && content.Settings.MemoryEnabled && user.Eligible(now);
        switch (action.Kind) {
            case "saveMemory" when writeMemory && text is { Length: > 0 and <= 240 }:
                if (action.Id is { } id) {
                    int index = content.Memories.FindIndex(m => m.Id == id);
                    if (index < 0) {
                        return AssistantErrors.Conflict;
                    }
                    content.Memories[index] = new AssistantMemory(id, text);
                } else if (content.Memories.Count < 20) {
                    content.Memories.Add(new AssistantMemory(Guid.NewGuid(), text));
                } else {
                    return AssistantErrors.Limited;
                }
                break;
            case "deleteMemory" when action.Id.HasValue:
                if (content.Memories.RemoveAll(m => m.Id == action.Id) == 0) {
                    return AssistantErrors.Conflict;
                }
                break;
            case "clearMemory":
                content.Memories.Clear();
                content.Experiment = null;
                break;
            case "clearHistory":
                content.Messages.Clear();
                break;
            case "startExperiment" when writeMemory && text is { Length: > 0 and <= 300 }:
                DateOnly day = LocalCalendar.DateAt(now, AssistantAllowance.Zone(user));
                int untilMonday = 7 - (((int)day.DayOfWeek + 6) % 7);
                content.Experiment = new AssistantExperiment(text, day.AddDays(untilMonday), Feedback: null);
                break;
            case "feedback" when writeMemory && text is { Length: > 0 and <= 600 } && content.Experiment is { } step:
                content.Experiment = step with { Feedback = text };
                break;
            case "closeExperiment":
                content.Experiment = null;
                break;
            case "dismissInitiative":
                content.SilencedUntilUtc = now.AddDays(7);
                return null;
            default:
                return AssistantErrors.Invalid;
        }
        content.ForgetContext();
        return null;
    }

    public async Task<Result<AssistantState>> SendAsync(SendAssistantMessageCommand request, CancellationToken cancellationToken) {
        if (request.OperationId == Guid.Empty || request.ReportId == Guid.Empty || string.IsNullOrWhiteSpace(request.Text) ||
            request.Text.Length > 4000 || !ValidDays(request.OnceDiaryDays)) {
            return Result.Failure<AssistantState>(AssistantErrors.Invalid);
        }
        Result<UserId> owner = await OwnerAsync(request.UserId, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<AssistantState>(owner.Error);
        }
        string fingerprint = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("assistant-v1:" + JsonSerializer.Serialize(request))));
        Admission admission = await ReserveAsync(owner.Value, request, fingerprint, cancellationToken);
        if (admission.Error is not null) {
            return Result.Failure<AssistantState>(admission.Error);
        }
        if (admission.Replay is not null) {
            return Result.Success(admission.Replay);
        }
        AssistantReply reply;
        bool sent = false;
        try {
            string? payload = await context.BuildAsync(owner.Value, admission.Content!, request.Text.Trim(), admission.Days,
                admission.Zone!, clock.GetUtcNow().UtcDateTime, request.ReportId, cancellationToken);
            sent = payload is not null;
            reply = payload is null ? new AssistantReply(request.ReportId.HasValue ? "context" : "input_limit", CostMicrousd: 0) :
                await sender.Send(new GenerateAssistantReplyCommand(owner.Value.Value, request.OperationId,
                    admission.Content!.Settings.Language, payload), cancellationToken);
        } catch {
            // Settle an already reserved operation even if the browser disconnected.
            using var recovery = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            await CompleteAsync(owner.Value, request, fingerprint, admission.Days,
                new AssistantReply("interrupted", CostMicrousd: sent ? null : 0, AmbiguousCharge: sent), recovery.Token);
            throw;
        }
        using var settlement = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        Completion result = await CompleteAsync(owner.Value, request, fingerprint, admission.Days, reply, settlement.Token);
        return result.State is null ? Result.Failure<AssistantState>(result.Error!) : Result.Success(result.State);
    }

    private Task<Admission> ReserveAsync(UserId owner, SendAssistantMessageCommand request, string fingerprint,
        CancellationToken cancellationToken) => store.ExecuteAsync(async token => {
            UserAssistantAccess? profile = await profiles.LockAsync(owner, token);
            AssistantConversation? row = await store.LoadAsync(owner, token);
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (profile?.Eligible(now) != true || row is null) {
                return new Admission(AssistantErrors.Denied);
            }
            var content = AssistantContent.Load(row.Content, profile);
            int days = request.OnceDiaryDays > 0 ? request.OnceDiaryDays : content.Settings.DiaryDays;
            if (!content.Accepted(profile) || (!options.DiaryEnabled && (days > 0 || content.Settings.IncludeGoals)) ||
                (!options.MemoryEnabled && content.Settings.MemoryEnabled) || (request.ReportId.HasValue && days == 0)) {
                return new Admission(AssistantErrors.Denied);
            }
            AssistantReceipt? old = await store.FindAsync(owner, request.OperationId, token);
            if (old is not null) {
                return old.Published && content.LastOperation == request.OperationId && string.Equals(content.LastFingerprint, fingerprint, StringComparison.Ordinal)
                    ? new Admission(Error: null, Replay: reader.Project(row, profile)) : new Admission(AssistantErrors.Conflict);
            }
            var quota = AssistantAllowance.Load(row.Allowance);
            if (request.Revision != row.Revision || (quota.Pending.HasValue && quota.Expires > now)) {
                return new Admission(AssistantErrors.Conflict);
            }
            if (quota.Pending is { } expired && await store.FindAsync(owner, expired, token) is { Settled: false } receipt) {
                receipt.Settle(published: false, ambiguous: true, actual: null, input: null, output: null, promptVersion: null);
            }
            quota.Refresh(profile, options, now);
            if (quota.RateCount >= 6 || quota.Daily(options) < 1) {
                return new Admission(AssistantErrors.Limited);
            }
            quota.Reserve(request.OperationId, now);
            store.Add(new AssistantReceipt(owner, request.OperationId, now, AssistantBudget.PriceVersion, AssistantBudget.ReservedMicrousd));
            row.Reserve(JsonSerializer.Serialize(quota));
            return new Admission(Error: null, content, days, AssistantAllowance.Zone(profile));
        }, cancellationToken);

    private Task<Completion> CompleteAsync(UserId owner, SendAssistantMessageCommand request, string fingerprint,
        int days, AssistantReply reply, CancellationToken cancellationToken) => store.ExecuteAsync(async token => {
            UserAssistantAccess? profile = await profiles.LockAsync(owner, token);
            AssistantConversation? row = await store.LoadAsync(owner, token);
            AssistantReceipt? receipt = await store.FindAsync(owner, request.OperationId, token);
            if (row is null || receipt?.Settled != false) {
                return new Completion(State: null, AssistantErrors.Conflict);
            }
            DateTime now = clock.GetUtcNow().UtcDateTime;
            var quota = AssistantAllowance.Load(row.Allowance);
            bool current = quota.Pending == request.OperationId && quota.Expires > now && profile?.Eligible(now) == true &&
                await AssistantFeature.IsEnabledAsync(sender, owner.Value, token);
            AssistantContent? content = profile is null ? null : AssistantContent.Load(row.Content, profile);
            current = current && content?.Accepted(profile!) == true;
            bool publish = current && reply.Failure is null && !string.IsNullOrWhiteSpace(reply.Text);
            receipt.Settle(publish, reply.AmbiguousCharge, reply.CostMicrousd, reply.InputTokens, reply.OutputTokens, reply.PromptVersion);
            if (quota.Pending != request.OperationId || profile is null || content is null) {
                return new Completion(State: null, AssistantErrors.Conflict);
            }
            quota.Settle(receipt, publish && !reply.OffTopic);
            if (publish) {
                StoreAnswer(content, request, reply, days, now);
                content.LastFingerprint = fingerprint;
                content.LastOperation = request.OperationId;
            }
            content.Save(row, quota);
            if (publish) {
                return new Completion(reader.Project(row, profile), Error: null);
            }
            Error failure = reply.Failure is "input_limit" ? AssistantErrors.ContextLimit : AssistantErrors.Failed;
            return new Completion(State: null, current ? failure : AssistantErrors.Conflict);
        }, cancellationToken);

    private void StoreAnswer(AssistantContent content, SendAssistantMessageCommand request, AssistantReply reply, int days, DateTime now) {
        bool isolated = request.OnceDiaryDays > 0 || request.ReportId.HasValue;
        bool remember = content.Settings.MemoryEnabled && !isolated;
        // A draft belongs to the latest answer. Never carry one-time context into a future turn.
        content.DiscardSuggestedReply();
        content.Messages.Add(new AssistantMessage(request.OperationId, "user", request.Text.Trim(), now, days, SuggestedMemory: null, SuggestedExperiment: null, Action: null));
        ActionModel? offer = options.ActionsEnabled && reply.Action is { } action
            ? new ActionModel(action.Kind, action.Title, action.Description, action.Servings,
                [.. action.Ingredients.Select(item => new IngredientModel(item.Name, item.Amount))], action.Steps,
                [.. action.Meals.Select(meal => new PlanMealModel(meal.Day, meal.MealType, meal.Title, meal.Servings))])
            : null;
        content.Messages.Add(new AssistantMessage(Guid.NewGuid(), "assistant", reply.Text!, now, days,
            remember ? reply.SuggestedMemory : null, remember ? reply.SuggestedExperiment : null, offer,
            isolated || reply.OffTopic ? null : reply.SuggestedReply));
        if (content.Messages.Count > 100) {
            content.Messages.RemoveRange(0, content.Messages.Count - 100);
        }
        content.ContextCount = isolated ? 0 : Math.Min(6, content.ContextCount + 2);
    }

    private sealed record Admission(Error? Error, AssistantContent? Content = null, int Days = 0, TimeZoneInfo? Zone = null,
        AssistantState? Replay = null);
    private sealed record Completion(AssistantState? State, Error? Error);
}
