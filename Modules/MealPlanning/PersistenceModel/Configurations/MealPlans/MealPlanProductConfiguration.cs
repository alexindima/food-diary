using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.MealPlanning.PersistenceModel.Configurations.MealPlans;

internal sealed class MealPlanProductConfiguration : IEntityTypeConfiguration<MealPlanProduct> {
    public void Configure(EntityTypeBuilder<MealPlanProduct> builder) {
        builder.Ignore(product => product.ProductSnapshot);
        builder.Property(product => product.Id).HasConversion(id => id.Value, value => new MealPlanProductId(value));
        builder.Property(product => product.MealPlanDayId).HasConversion(id => id.Value, value => new MealPlanDayId(value));
        builder.Property(product => product.ProductId).HasConversion(id => id.Value, value => new ProductId(value));
        builder.Property(product => product.MealType).HasConversion<string>();
        builder.HasIndex(product => product.ProductId);
        builder.ToTable(table => table.HasCheckConstraint("CK_MealPlanProducts_Amount", "\"Amount\" > 0 AND \"Amount\" <= 100000"));
    }
}
