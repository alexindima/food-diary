using FoodDiary.Modules.EmailTemplates.Domain.Entities;
using FoodDiary.Modules.EmailTemplates.PersistenceModel;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.EmailTemplates.Infrastructure.Persistence;

public sealed class EmailTemplatesDbContext(DbContextOptions<EmailTemplatesDbContext> options) : DbContext(options) {
    public DbSet<EmailTemplate> EmailTemplates => Set<EmailTemplate>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.ApplyEmailTemplatesPersistenceModel();
}
