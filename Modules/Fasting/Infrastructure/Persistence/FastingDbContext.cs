using FoodDiary.Modules.Fasting.PersistenceModel;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Modules.Fasting.Infrastructure.Persistence;

public sealed class FastingDbContext(DbContextOptions<FastingDbContext> options) : DbContext(options) {
    public DbSet<FastingPlan> FastingPlans => Set<FastingPlan>();
    public DbSet<FastingOccurrence> FastingOccurrences => Set<FastingOccurrence>();
    public DbSet<FastingCheckIn> FastingCheckIns => Set<FastingCheckIn>();
    public DbSet<FastingSession> FastingSessions => Set<FastingSession>();
    public DbSet<FastingTelemetryEvent> FastingTelemetryEvents => Set<FastingTelemetryEvent>();

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default) {
        try {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        } catch (DbUpdateException exception) when (exception.InnerException is PostgresException {
            SqlState: PostgresErrorCodes.UniqueViolation,
            SchemaName: "public",
            TableName: "FastingPlans",
            ConstraintName: "IX_FastingPlans_OneActivePerUser",
        }) {
            throw new DbUpdateConcurrencyException("Another request already started a fasting plan for this user.", exception);
        } catch (DbUpdateException exception) when (exception.InnerException is PostgresException {
            SqlState: PostgresErrorCodes.UniqueViolation,
            SchemaName: "public",
            TableName: "FastingOccurrences",
            ConstraintName: "IX_FastingOccurrences_PlanId_SequenceNumber",
        }) {
            // EF may insert the next period before the old period's status check runs.
            throw new DbUpdateConcurrencyException("Another request already advanced this fasting plan.", exception);
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.ApplyFastingPersistenceModel();
    }
}
