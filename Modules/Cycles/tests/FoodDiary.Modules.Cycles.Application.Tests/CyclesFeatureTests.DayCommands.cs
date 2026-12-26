using FluentValidation.Results;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Cycles.Application.Commands.ClearCycleDay;
using FoodDiary.Modules.Cycles.Application.Commands.UpsertCycleDay;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Cycles.Application.Tests;

public partial class CyclesFeatureTests {

    [Fact]
    public async Task UpsertCycleDayCommandValidator_WithOutOfRangeSymptoms_Fails() {
        var validator = new UpsertCycleDayCommandValidator();
        var command = new UpsertCycleDayCommand(
            Guid.NewGuid(),
            Guid.NewGuid(),
            DateOnly.FromDateTime(DateTime.UtcNow),
            Bleeding: null,
            Symptoms: [new SymptomLogCommandModel((int)CycleSymptomCategory.Pain, 11, [], Note: null, ClearNote: false)],
            FertilitySignal: null);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithEmptyCycleId_ReturnsValidationFailure() {
        var handler = new UpsertCycleDayCommandHandler(
            new NoopCycleRepository(),
            CreateCurrentUserAccessService(User.Create("cycle-empty@example.com", "hash")), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                Guid.NewGuid(),
                Guid.Empty,
                DateOnly.FromDateTime(DateTime.UtcNow),
                Bleeding: null,
                Symptoms: [],
                FertilitySignal: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("CycleProfileId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new UpsertCycleDayCommandHandler(
            new NoopCycleRepository(),
            CreateCurrentUserAccessService(User.Create("cycle-day-empty-user@example.com", "hash")), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                Guid.Empty,
                Guid.NewGuid(),
                DateOnly.FromDateTime(DateTime.UtcNow),
                Bleeding: null,
                Symptoms: [],
                FertilitySignal: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("cycle-day-deleted-user@example.com", "hash");
        user.MarkDeleted(DateTime.UtcNow);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                DateOnly.FromDateTime(DateTime.UtcNow),
                Bleeding: null,
                Symptoms: [],
                FertilitySignal: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.False(repository.WasUpdated);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WhenProfileMissing_ReturnsNotFound() {
        var user = User.Create("cycle-day-missing@example.com", "hash");
        var handler = new UpsertCycleDayCommandHandler(new NoopCycleRepository(), CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                Guid.NewGuid(),
                DateOnly.FromDateTime(DateTime.UtcNow),
                new BleedingLogCommandModel((int)BleedingType.Bleeding, (int)CycleFlowLevel.Medium, PainImpact: 2, Notes: null, ClearNotes: false),
                Symptoms: [],
                FertilitySignal: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Cycle.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithValidCommand_UpdatesProfileAndReturnsDay() {
        var user = User.Create("cycle-day-success@example.com", "hash");
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());
        DateOnly date = new(2026, 4, 2);

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                date,
                new BleedingLogCommandModel((int)BleedingType.Bleeding, (int)CycleFlowLevel.Medium, PainImpact: 3, Notes: "note", ClearNotes: false),
                [new SymptomLogCommandModel((int)CycleSymptomCategory.Craving, 7, ["sweet"], Note: null, ClearNote: false)],
                FertilitySignal: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(profile.Id.Value, result.Value.CycleProfileId);
        Assert.Single(result.Value.BleedingEntries);
        Assert.Single(result.Value.Symptoms);
        Assert.True(repository.WasUpdated);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithNoBleedingAndFertilitySignal_UpdatesProfileAndReturnsDay() {
        var user = User.Create("cycle-day-fertility@example.com", "hash");
        DateOnly date = new(2026, 4, 3);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                date,
                Bleeding: null,
                Symptoms: [],
                new FertilitySignalCommandModel(
                    BasalBodyTemperatureCelsius: 36.62,
                    OvulationTestResult: (int)OvulationTestResult.Positive,
                    CervicalFluid: "egg white",
                    HadSex: true,
                    Notes: "peak",
                    ClearNotes: false)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value.BleedingEntries);
        FertilitySignalModel signal = Assert.IsType<FertilitySignalModel>(result.Value.FertilitySignal);
        Assert.Equal(36.62, signal.BasalBodyTemperatureCelsius);
        Assert.Equal(OvulationTestResult.Positive, signal.OvulationTestResult);
        Assert.Equal("egg white", signal.CervicalFluid);
        Assert.True(signal.HadSex);
        Assert.Equal("peak", signal.Notes);
        Assert.True(repository.WasUpdated);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithFertilitySignalAndNoConsent_ReturnsValidationFailure() {
        var user = User.Create("cycle-day-no-fertility-consent@example.com", "hash");
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                new DateOnly(2026, 4, 3),
                Bleeding: null,
                Symptoms: [],
                new FertilitySignalCommandModel(
                    BasalBodyTemperatureCelsius: 36.6,
                    OvulationTestResult: null,
                    CervicalFluid: null,
                    HadSex: null,
                    Notes: null,
                    ClearNotes: false)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Validation.Invalid", result.Error.Code),
            () => Assert.False(repository.WasUpdated));
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithClearBleeding_RemovesOnlyBleedingEntries() {
        var user = User.Create("cycle-day-clear-bleeding@example.com", "hash");
        DateOnly date = new(2026, 4, 3);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        profile.UpsertBleedingEntry(date, BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: 3, notes: null);
        profile.UpsertSymptomEntry(date, CycleSymptomCategory.Pain, 4, tags: [], note: null);
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                date,
                Bleeding: null,
                Symptoms: [],
                FertilitySignal: null,
                ClearBleeding: true),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value.BleedingEntries);
        Assert.Single(result.Value.Symptoms);
        Assert.True(repository.WasUpdated);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithClearSymptomCategories_RemovesOnlySelectedSymptoms() {
        var user = User.Create("cycle-day-clear-symptom@example.com", "hash");
        DateOnly date = new(2026, 4, 3);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        profile.UpsertBleedingEntry(date, BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: 3, notes: null);
        profile.UpsertSymptomEntry(date, CycleSymptomCategory.Pain, 4, tags: [], note: null);
        profile.UpsertSymptomEntry(date, CycleSymptomCategory.Mood, 6, tags: [], note: null);
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                date,
                Bleeding: null,
                Symptoms: [],
                FertilitySignal: null,
                ClearSymptomCategories: [(int)CycleSymptomCategory.Pain]),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(result.Value.BleedingEntries);
        CycleSymptomEntryModel remaining = Assert.Single(result.Value.Symptoms);
        Assert.Equal(CycleSymptomCategory.Mood, remaining.Category);
        Assert.True(repository.WasUpdated);
    }

    [Fact]
    public async Task UpsertCycleDayCommandHandler_WithClearFertilitySignal_RemovesOnlyFertilityData() {
        var user = User.Create("cycle-day-clear-fertility@example.com", "hash");
        DateOnly date = new(2026, 4, 3);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        profile.UpsertBleedingEntry(date, BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: 3, notes: null);
        profile.UpsertSymptomEntry(date, CycleSymptomCategory.Pain, 4, tags: [], note: null);
        profile.UpsertFertilitySignal(date, 36.6, OvulationTestResult.Negative, cervicalFluid: null, hadSex: null, notes: null);
        var repository = new InMemoryCycleRepository(profile);
        var handler = new UpsertCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result<CycleLogDayModel> result = await handler.Handle(
            new UpsertCycleDayCommand(
                user.Id.Value,
                profile.Id.Value,
                date,
                Bleeding: null,
                Symptoms: [],
                FertilitySignal: null,
                ClearFertilitySignal: true),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(result.Value.FertilitySignal);
        Assert.Single(result.Value.BleedingEntries);
        Assert.Single(result.Value.Symptoms);
        Assert.True(repository.WasUpdated);
    }

    [Fact]
    public async Task ClearCycleDayCommandHandler_WithExistingDay_RemovesAllDayLogs() {
        var user = User.Create("cycle-day-clear@example.com", "hash");
        DateOnly date = new(2026, 4, 2);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        profile.UpsertBleedingEntry(date, BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: 3, notes: "note");
        profile.UpsertSymptomEntry(date, CycleSymptomCategory.Craving, 7, ["sweet"], note: null);
        profile.UpsertFertilitySignal(date, 36.62, OvulationTestResult.Positive, "egg white", hadSex: true, notes: null);
        var repository = new InMemoryCycleRepository(profile);
        var handler = new ClearCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result result = await handler.Handle(
            new ClearCycleDayCommand(user.Id.Value, profile.Id.Value, date),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(profile.BleedingEntries);
        Assert.Empty(profile.SymptomEntries);
        Assert.Empty(profile.FertilitySignals);
        Assert.True(repository.WasUpdated);
    }

    [Fact]
    public async Task ClearCycleDayCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new ClearCycleDayCommandHandler(
            new NoopCycleRepository(),
            CreateCurrentUserAccessService(User.Create("cycle-clear-empty-user@example.com", "hash")), CreateCalendar());

        Result result = await handler.Handle(
            new ClearCycleDayCommand(Guid.Empty, Guid.NewGuid(), DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task ClearCycleDayCommandHandler_WithEmptyProfileId_ReturnsValidationFailure() {
        var user = User.Create("cycle-clear-empty-profile@example.com", "hash");
        var handler = new ClearCycleDayCommandHandler(new NoopCycleRepository(), CreateCurrentUserAccessService(user), CreateCalendar());

        Result result = await handler.Handle(
            new ClearCycleDayCommand(user.Id.Value, Guid.Empty, DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task ClearCycleDayCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("cycle-clear-deleted-user@example.com", "hash");
        user.MarkDeleted(DateTime.UtcNow);
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        var repository = new InMemoryCycleRepository(profile);
        var handler = new ClearCycleDayCommandHandler(repository, CreateCurrentUserAccessService(user), CreateCalendar());

        Result result = await handler.Handle(
            new ClearCycleDayCommand(user.Id.Value, profile.Id.Value, DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.False(repository.WasUpdated);
    }

    [Fact]
    public async Task ClearCycleDayCommandHandler_WhenProfileMissing_ReturnsNotFound() {
        var user = User.Create("cycle-clear-missing-profile@example.com", "hash");
        var handler = new ClearCycleDayCommandHandler(new NoopCycleRepository(), CreateCurrentUserAccessService(user), CreateCalendar());

        Result result = await handler.Handle(
            new ClearCycleDayCommand(user.Id.Value, Guid.NewGuid(), DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Cycle.NotFound", result.Error.Code);
    }
}
