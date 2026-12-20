using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.EmailTemplates.PersistenceModel;

public static class EmailTemplatesPersistenceModelRegistration {
    public static ModelBuilder ApplyEmailTemplatesPersistenceModel(this ModelBuilder modelBuilder) {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(EmailTemplatesPersistenceModelRegistration).Assembly);
        return modelBuilder;
    }
}
