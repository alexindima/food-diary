using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.Persistence.Composition;

internal static class DietologistCrossModuleRelationships {
    internal static void Configure(ModelBuilder modelBuilder) {
        // The completion remains in history even if its supporting diary entry is removed.
        modelBuilder.Entity<ClientTask>().HasOne<Meal>().WithMany()
            .HasForeignKey(task => task.LinkedMealId)
            .OnDelete(DeleteBehavior.SetNull);

        modelBuilder.Entity<ClientTask>().HasOne<User>()
            .WithMany()
            .HasForeignKey(task => task.DietologistUserId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<ClientTask>().HasOne<User>()
            .WithMany()
            .HasForeignKey(task => task.ClientUserId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<DietologistInvitation>().HasOne<User>()
            .WithMany()
            .HasForeignKey(e => e.ClientUserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<DietologistInvitation>().HasOne<User>()
            .WithMany()
            .HasForeignKey(e => e.DietologistUserId)
            .IsRequired(false)
            .OnDelete(DeleteBehavior.SetNull);

        modelBuilder.Entity<RecommendationBulkDispatch>().HasOne<User>()
            .WithMany()
            .HasForeignKey(dispatch => dispatch.DietologistUserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<RecommendationBulkDispatch>().HasOne<User>()
            .WithMany()
            .HasForeignKey(dispatch => dispatch.ClientUserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<RecommendationComment>().HasOne<User>()
            .WithMany()
            .HasForeignKey(e => e.AuthorUserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<Recommendation>().HasOne<Meal>().WithMany()
            .HasForeignKey(e => e.LinkedMealId)
            .OnDelete(DeleteBehavior.SetNull);

        modelBuilder.Entity<Recommendation>().HasOne<User>()
            .WithMany()
            .HasForeignKey(e => e.DietologistUserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<Recommendation>().HasOne<User>()
            .WithMany()
            .HasForeignKey(e => e.ClientUserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<RecommendationTemplate>().HasOne<User>()
            .WithMany()
            .HasForeignKey(template => template.DietologistUserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
