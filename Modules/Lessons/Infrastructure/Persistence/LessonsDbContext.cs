using FoodDiary.Modules.Lessons.PersistenceModel;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Lessons.Infrastructure.Persistence;

public sealed class LessonsDbContext(DbContextOptions<LessonsDbContext> options) : DbContext(options) {
    public DbSet<LessonCategoryDefinition> LessonCategoryDefinitions => Set<LessonCategoryDefinition>();
    public DbSet<NutritionLesson> NutritionLessons => Set<NutritionLesson>();
    public DbSet<UserLessonProgress> UserLessonProgress => Set<UserLessonProgress>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.ApplyLessonsPersistenceModel();
    }
}
