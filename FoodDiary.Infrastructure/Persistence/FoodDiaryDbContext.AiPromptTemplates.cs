using FoodDiary.Modules.AiPromptTemplates.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.Persistence;

public sealed partial class FoodDiaryDbContext {
    public DbSet<AiPromptTemplate> AiPromptTemplates => Set<AiPromptTemplate>();
}
