using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

internal sealed class AssistantAllowance {
    public DateTime PeriodEnd { get; set; }
    public DateTime DayEnd { get; set; }
    public DateTime MonthEnd { get; set; }
    public int Used { get; set; }
    public int DayUsed { get; set; }
    public int Carry { get; set; }
    public long Spent { get; set; }
    public long TrialSpent { get; set; }
    public bool Trial { get; set; }
    public Guid? Pending { get; set; }
    public DateTime Expires { get; set; }
    public DateTime LastStarted { get; set; }
    public int RateCount { get; set; }
    public DateTime RateUntil { get; set; }

    public static AssistantAllowance Load(string? document) => document is null
        ? new AssistantAllowance() : JsonSerializer.Deserialize<AssistantAllowance>(document)!;

    public static TimeZoneInfo Zone(UserAssistantAccess user) =>
        LocalCalendar.TryResolve(user.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone) ? zone : TimeZoneInfo.Utc;

    public void Refresh(UserAssistantAccess user, AssistantOptions limits, DateTime now) {
        TimeZoneInfo zone = Zone(user);
        DateOnly today = LocalCalendar.DateAt(now, zone);
        DateOnly monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        bool trial = !user.Premium && user.TrialStartUtc <= now && user.TrialEndUtc > now;
        if (MonthEnd <= now) {
            Spent = 0;
            MonthEnd = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(1);
        }
        if (DayEnd <= now) {
            DayEnd = LocalCalendar.StartOfDayUtc(today.AddDays(1), zone);
            DayUsed = 0;
        }
        if (PeriodEnd <= now || Trial != trial) {
            DateTime start = LocalCalendar.StartOfDayUtc(monday, zone);
            Carry = !trial && !Trial && PeriodEnd == start ? Math.Clamp(limits.WeeklyReplies - Math.Max(0, Used - Carry), 0, 20) : 0;
            PeriodEnd = trial ? user.TrialEndUtc!.Value : LocalCalendar.StartOfDayUtc(monday.AddDays(7), zone);
            Used = 0;
            Trial = trial;
        }
        if (now >= RateUntil) {
            RateUntil = now.AddMinutes(1);
            RateCount = 0;
        }
    }

    public int Remaining(AssistantOptions limits) {
        long money = Trial ? Math.Min(limits.TrialChatMicrousd - TrialSpent, limits.MonthlyChatMicrousd - Spent)
            : limits.MonthlyChatMicrousd - Spent;
        int slots = (Trial ? limits.TrialReplies : limits.WeeklyReplies + Carry) - Used;
        return (int)Math.Max(0, Math.Min(slots, money / AssistantBudget.ReservedMicrousd));
    }

    public int Daily(AssistantOptions limits) =>
        Math.Min(Remaining(limits), Math.Max(0, (Trial ? limits.TrialDailyReplies : limits.DailyReplies) - DayUsed));

    public DateTime ResetsAt(AssistantOptions limits) {
        DateTime next = Daily(limits) == 0 && Remaining(limits) > 0 ? DayEnd : PeriodEnd;
        if (limits.MonthlyChatMicrousd - Spent < AssistantBudget.ReservedMicrousd) {
            int maximum = Trial ? limits.TrialReplies : limits.WeeklyReplies + Carry;
            if (Used < maximum && (!Trial || limits.TrialChatMicrousd - TrialSpent >= AssistantBudget.ReservedMicrousd)) {
                next = MonthEnd;
            } else if (MonthEnd > next && !Trial) {
                next = MonthEnd;
            }
        }
        return next;
    }

    public void Reserve(Guid operationId, DateTime now) {
        Pending = operationId;
        LastStarted = now;
        Expires = now.AddMinutes(3);
        RateCount++;
        Spent += AssistantBudget.ReservedMicrousd;
        if (Trial) {
            TrialSpent += AssistantBudget.ReservedMicrousd;
        }
    }

    public void Settle(AssistantReceipt receipt, bool consume) {
        if (Pending != receipt.OperationId) {
            return;
        }
        Pending = null;
        Spent += receipt.Microusd - AssistantBudget.ReservedMicrousd;
        if (Trial) {
            TrialSpent += receipt.Microusd - AssistantBudget.ReservedMicrousd;
        }
        if (consume) {
            Used++;
            DayUsed++;
        }
    }
}
