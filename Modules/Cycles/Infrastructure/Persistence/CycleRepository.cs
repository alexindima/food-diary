using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Cycles.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Cycles.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Cycles.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using System.Linq.Expressions;

namespace FoodDiary.Modules.Cycles.Infrastructure.Persistence;

public sealed class CycleRepository(DbSet<CycleProfile> profiles) : ICycleWriteRepository, ICycleReadModelRepository {
    private static readonly Expression<Func<CycleProfile, CycleProfileReadModel>> ReadModelProjection = profile =>
        new CycleProfileReadModel(
            profile.Id.Value,
            profile.UserId.Value,
            profile.Mode,
            profile.Confidence,
            profile.TrackingStartDate,
            profile.AverageCycleLength,
            profile.AveragePeriodLength,
            profile.LutealLength,
            profile.IsRegular,
            profile.IsOnboardingComplete,
            profile.ShowFertilityEstimates,
            profile.DiscreetNotifications,
            profile.Notes,
            profile.BleedingEntries.Select(entry => new BleedingEntryReadModel(
                entry.Id.Value, entry.CycleProfileId.Value, entry.Date, entry.Type, entry.Flow, entry.PainImpact, entry.Notes)).ToList(),
            profile.SymptomEntries.Select(entry => new CycleSymptomEntryReadModel(
                entry.Id.Value, entry.CycleProfileId.Value, entry.Date, entry.Category, entry.Intensity, entry.Tags, entry.Note)).ToList(),
            profile.Factors.Select(factor => new CycleFactorReadModel(
                factor.Id.Value, factor.CycleProfileId.Value, factor.Type, factor.StartDate, factor.EndDate, factor.Notes)).ToList(),
            profile.FertilitySignals.Select(signal => new FertilitySignalReadModel(
                signal.Id.Value, signal.CycleProfileId.Value, signal.Date, signal.BasalBodyTemperatureCelsius,
                signal.OvulationTestResult, signal.CervicalFluid, signal.HadSex, signal.Notes)).ToList(),
            profile.MenstrualEpisodes.Select(episode => new MenstrualEpisodeReadModel(
                episode.Id.Value, episode.CycleProfileId.Value, episode.StartDate, episode.EndDate,
                episode.Status, episode.ExcludedFromPredictions)).ToList(),
            profile.Goal,
            profile.ReproductiveState,
            profile.HideFromDashboard,
            profile.Consents.Select(consent => new CycleConsentReadModel(
                consent.Id.Value, consent.CycleProfileId.Value, consent.Purpose,
                consent.GrantedAtUtc, consent.RevokedAtUtc)).ToList(),
            profile.PredictionRevisions
                .OrderByDescending(revision => revision.GeneratedAtUtc)
                .Take(12)
                .Select(revision => new CyclePredictionRevisionReadModel(
                    revision.Id.Value,
                    revision.GeneratedAtUtc,
                    revision.NextPeriodStartFrom,
                    revision.NextPeriodStartTo,
                    revision.Confidence,
                    revision.DataSufficiency,
                    revision.PatternConsistency,
                    revision.CompletedCycleCount,
                    revision.CalibrationSampleCount,
                    revision.HistoricalCoveragePercent,
                    revision.MeanAbsoluteErrorDays,
                    revision.ReasonCodes,
                    revision.AlgorithmVersion)).ToList(),
            profile.DayNotes.Select(note => new CycleDayNoteReadModel(note.Id.Value, note.CycleProfileId.Value, note.Date, note.Notes)).ToList());

    public async Task<CycleProfile> AddAsync(CycleProfile profile, CancellationToken cancellationToken = default) {
        await profiles.AddAsync(profile, cancellationToken);
        return profile;
    }

    public async Task UpdateAsync(CycleProfile profile, CancellationToken cancellationToken = default) {
        // Always update the root so child-only edits also compare its original PostgreSQL xmin.
        profiles.Update(profile);
        await Task.CompletedTask;
    }

    public Task DeleteAsync(CycleProfile profile, CancellationToken cancellationToken = default) {
        profiles.Remove(profile);
        return Task.CompletedTask;
    }

    public async Task<CycleProfile?> GetByIdAsync(
        CycleProfileId id,
        UserId userId,
        bool includeDetails = false,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        IQueryable<CycleProfile> query = BuildQuery(includeDetails, asTracking)
            .Where(profile => profile.Id == id && profile.UserId == userId);

        return await query.FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<CycleProfile?> GetCurrentAsync(
        UserId userId,
        bool includeDetails = false,
        CancellationToken cancellationToken = default) {
        // The create command can update an existing profile. Keep its shadow version in the tracker.
        IOrderedQueryable<CycleProfile> query = BuildQuery(includeDetails, asTracking: true)
            .Where(profile => profile.UserId == userId)
            .OrderByDescending(profile => profile.CreatedOnUtc);

        return await query.FirstOrDefaultAsync(cancellationToken);
    }

    public Task<CyclePrivacyReadModel?> GetPrivacyAsync(
        UserId userId,
        CancellationToken cancellationToken = default) =>
        CurrentProfiles(userId)
            .Select(profile => new CyclePrivacyReadModel(
                profile.Id.Value,
                profile.Consents.Any(consent => consent.Purpose == CycleConsentPurpose.NutritionInsights && consent.RevokedAtUtc == null),
                profile.Consents.Any(consent => consent.Purpose == CycleConsentPurpose.FertilitySignals && consent.RevokedAtUtc == null)))
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<CycleProfileReadModel?> GetCurrentReadModelAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        return await CurrentProfiles(userId)
            .AsSplitQuery()
            .Select(ReadModelProjection)
            .FirstOrDefaultAsync(cancellationToken);
    }

    private IOrderedQueryable<CycleProfile> CurrentProfiles(UserId userId) =>
        profiles.AsNoTracking()
            .Where(profile => profile.UserId == userId)
            .OrderByDescending(profile => profile.CreatedOnUtc).ThenByDescending(profile => profile.Id);

    private IQueryable<CycleProfile> BuildQuery(bool includeDetails, bool asTracking) {
        IQueryable<CycleProfile> query = asTracking
            ? profiles.AsTracking()
            : profiles.AsNoTracking();

        if (includeDetails) {
            query = query
                .AsSplitQuery()
                .Include(profile => profile.DayNotes)
                .Include(profile => profile.Factors)
                .Include(profile => profile.BleedingEntries)
                .Include(profile => profile.SymptomEntries)
                .Include(profile => profile.FertilitySignals);
            query = query.Include(profile => profile.MenstrualEpisodes);
            query = query.Include(profile => profile.Consents);
            query = query.Include(profile => profile.PredictionRevisions);
        }

        return query;
    }
}
