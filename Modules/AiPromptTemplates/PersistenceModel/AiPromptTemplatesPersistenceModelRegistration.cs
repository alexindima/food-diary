using FoodDiary.Modules.AiPromptTemplates.PersistenceModel.Configurations;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.AiPromptTemplates.PersistenceModel;

public static class AiPromptTemplatesPersistenceModelRegistration {
    public static ModelBuilder ApplyAiPromptTemplatesPersistenceModel(this ModelBuilder modelBuilder) {
        modelBuilder.ApplyConfiguration(new AiPromptTemplateConfiguration());
        return modelBuilder;
    }
}
