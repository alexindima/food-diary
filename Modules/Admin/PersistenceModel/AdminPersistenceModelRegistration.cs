using FoodDiary.Modules.Admin.PersistenceModel.Configurations;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.PersistenceModel;

public static class AdminPersistenceModelRegistration {
    public static ModelBuilder ApplyAdminPersistenceModel(this ModelBuilder modelBuilder) {
        modelBuilder.ApplyConfiguration(new AdminImpersonationSessionConfiguration());
        modelBuilder.ApplyConfiguration(new AdminMcpOperationConfiguration());
        modelBuilder.ApplyConfiguration(new AdminMcpQaAccountConfiguration());
        modelBuilder.Entity<BugAcknowledgementReceipt>(entity => {
            entity.ToTable("BugAcknowledgementReceipts");
            entity.HasKey(x => x.InboxId);
        });
        modelBuilder.Entity<DiaryFeedbackReceipt>(entity => {
            entity.ToTable("DiaryFeedbackReceipts");
            entity.HasKey(x => x.UserId);
            entity.Property(x => x.UserId).HasConversion(id => id.Value, value => new(value)).ValueGeneratedNever();
        });
        return modelBuilder;
    }
}
