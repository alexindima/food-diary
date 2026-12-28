using FoodDiary.Modules.Fasting.Domain.ValueObjects.Settings;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Common;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Commands.StartFasting;

internal static class FastingStartFactory {
    public static Result<(FastingPlan Plan, FastingOccurrence Occurrence)> Create(
        StartFastingCommand command,
        UserId userId,
        DateTime startedAtUtc,
        DateOnly startDate) {
        Result<FastingPlanType> planTypeResult = ResolvePlanType(command);
        if (planTypeResult.IsFailure) {
            return Result.Failure<(FastingPlan, FastingOccurrence)>(planTypeResult.Error);
        }

        try {
            return planTypeResult.Value switch {
                FastingPlanType.Intermittent => CreateIntermittent(command, userId, startedAtUtc),
                FastingPlanType.Extended => CreateExtended(command, userId, startedAtUtc),
                FastingPlanType.Cyclic => CreateCyclic(command, userId, startedAtUtc, startDate),
                _ => Result.Failure<(FastingPlan, FastingOccurrence)>(FastingErrors.InvalidProtocol),
            };
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<(FastingPlan, FastingOccurrence)>(FastingErrors.InvalidProtocol);
        }
    }

    private static Result<FastingPlanType> ResolvePlanType(StartFastingCommand command) {
        if (!string.IsNullOrWhiteSpace(command.PlanType)) {
            return EnumValueParser.ParseRequired<FastingPlanType>(command.PlanType, FastingErrors.InvalidProtocol);
        }

        FastingProtocol? protocol = EnumFilterParser.ParseOptional<FastingProtocol>(command.Protocol);
        if (protocol is null) {
            return Result.Success(FastingPlanType.Intermittent);
        }

        FastingPlanType planType = protocol.Value switch {
            FastingProtocol.Fast16Eat8 or FastingProtocol.Fast18Eat6 or FastingProtocol.Fast20Eat4 or FastingProtocol.CustomIntermittent => FastingPlanType.Intermittent,
            _ => FastingPlanType.Extended,
        };

        return Result.Success(planType);
    }

    private static Result<(FastingPlan Plan, FastingOccurrence Occurrence)> CreateIntermittent(
        StartFastingCommand command,
        UserId userId,
        DateTime startedAtUtc) {
        Result<FastingProtocol> protocolResult = EnumValueParser.ParseRequired<FastingProtocol>(command.Protocol, FastingErrors.InvalidProtocol);
        if (protocolResult.IsFailure) {
            return Result.Failure<(FastingPlan, FastingOccurrence)>(protocolResult.Error);
        }

        FastingProtocol protocol = protocolResult.Value;
        int duration = command.PlannedDurationHours ?? FastingSession.GetDefaultDuration(protocol);
        if (protocol == FastingProtocol.CustomIntermittent && (duration < 1 || duration >= 24)) {
            return Result.Failure<(FastingPlan, FastingOccurrence)>(FastingErrors.InvalidProtocol);
        }

        var plan = FastingPlan.CreateWithSettings(userId, IntermittentFastingSettings.Create(protocol, duration, 24 - duration), startedAtUtc);
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            userId,
            FastingOccurrenceKind.FastingWindow,
            startedAtUtc,
            sequenceNumber: 1,
            targetHours: duration,
            notes: command.Notes);

        return Result.Success((plan, occurrence));
    }

    private static Result<(FastingPlan Plan, FastingOccurrence Occurrence)> CreateExtended(
        StartFastingCommand command,
        UserId userId,
        DateTime startedAtUtc) {
        Result<FastingProtocol> protocolResult = EnumValueParser.ParseRequired<FastingProtocol>(command.Protocol, FastingErrors.InvalidProtocol);
        if (protocolResult.IsFailure) {
            return Result.Failure<(FastingPlan, FastingOccurrence)>(protocolResult.Error);
        }

        FastingProtocol protocol = protocolResult.Value;
        int duration = command.PlannedDurationHours ?? FastingSession.GetDefaultDuration(protocol);
        var plan = FastingPlan.CreateWithSettings(userId, ExtendedFastingSettings.Create(protocol, duration), startedAtUtc);
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            userId,
            FastingOccurrenceKind.FastDay,
            startedAtUtc,
            sequenceNumber: 1,
            targetHours: duration,
            notes: command.Notes);

        return Result.Success((plan, occurrence));
    }

    private static Result<(FastingPlan Plan, FastingOccurrence Occurrence)> CreateCyclic(
        StartFastingCommand command,
        UserId userId,
        DateTime startedAtUtc,
        DateOnly startDate) {
        int fastDays = command.CyclicFastDays ?? 1;
        int eatDays = command.CyclicEatDays ?? 1;
        int eatDayFastHours = command.CyclicEatDayFastHours ?? 16;
        int eatDayEatingWindowHours = command.CyclicEatDayEatingWindowHours ?? 8;

        var plan = FastingPlan.CreateWithSettings(userId,
            CyclicFastingSettings.FromDateTimeEncoding(fastDays, eatDays, eatDayFastHours, eatDayEatingWindowHours,
                startDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)),
            startedAtUtc);
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            userId,
            FastingOccurrenceKind.FastDay,
            startedAtUtc,
            sequenceNumber: 1,
            targetHours: 24,
            notes: command.Notes);

        return Result.Success((plan, occurrence));
    }
}
