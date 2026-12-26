using FoodDiary.Modules.AiPromptTemplates.Domain.Entities;
using FoodDiary.Modules.AiPromptTemplates.PersistenceModel;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Modules.AiPromptTemplates.Infrastructure.Persistence;

public sealed class AiPromptTemplatesDbContext(DbContextOptions<AiPromptTemplatesDbContext> options) : DbContext(options) {
    public DbSet<AiPromptTemplate> AiPromptTemplates => Set<AiPromptTemplate>();

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default) {
        try {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        } catch (DbUpdateException exception) when (exception.InnerException is PostgresException {
            SqlState: PostgresErrorCodes.UniqueViolation,
            SchemaName: "public",
            TableName: "AiPromptTemplates",
            ConstraintName: "IX_AiPromptTemplates_Key_Locale",
        }) {
            // The caller's unit of work rolls back and disposes the failed scope; do not retry tracked inserts.
            throw new DbUpdateConcurrencyException("An AI prompt with this key and locale was created by another request.", exception);
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.ApplyAiPromptTemplatesPersistenceModel();
}
