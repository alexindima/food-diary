using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyCheckIn.PersistenceModel;

public static class WeeklyCheckInPersistenceModelRegistration {
    public static ModelBuilder ApplyWeeklyCheckInPersistenceModel(this ModelBuilder modelBuilder) {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(WeeklyCheckInPersistenceModelRegistration).Assembly);
        return modelBuilder;
    }
}
