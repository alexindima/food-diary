using FoodDiary.Modules.Admin.PersistenceModel;
using FoodDiary.Modules.Admin.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.Infrastructure.Persistence;

public sealed class AdminDbContext(DbContextOptions<AdminDbContext> options) : DbContext(options) {
    public DbSet<AdminImpersonationSession> AdminImpersonationSessions => Set<AdminImpersonationSession>();
    public DbSet<AdminMcpOperation> AdminMcpOperations => Set<AdminMcpOperation>();
    public DbSet<AdminMcpQaAccount> AdminMcpQaAccounts => Set<AdminMcpQaAccount>();
    public DbSet<FeatureRollout> FeatureRollouts => Set<FeatureRollout>();
    public DbSet<FeatureTester> FeatureTesters => Set<FeatureTester>();
    public DbSet<BugAcknowledgementReceipt> BugAcknowledgementReceipts => Set<BugAcknowledgementReceipt>();
    public DbSet<DiaryFeedbackReceipt> DiaryFeedbackReceipts => Set<DiaryFeedbackReceipt>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.ApplyAdminPersistenceModel();
    }
}
