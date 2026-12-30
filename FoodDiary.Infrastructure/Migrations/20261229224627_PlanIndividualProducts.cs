using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class PlanIndividualProducts : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "MealPlanProducts",
            columns: table => new {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                MealPlanDayId = table.Column<Guid>(type: "uuid", nullable: false),
                MealType = table.Column<string>(type: "text", nullable: false),
                ProductId = table.Column<Guid>(type: "uuid", nullable: false),
                Amount = table.Column<double>(type: "double precision", nullable: false),
                CreatedOnUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                ModifiedOnUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
            },
            constraints: table => {
                table.PrimaryKey("PK_MealPlanProducts", x => x.Id);
                table.CheckConstraint("CK_MealPlanProducts_Amount", "\"Amount\" > 0 AND \"Amount\" <= 100000");
                table.ForeignKey(
                    name: "FK_MealPlanProducts_MealPlanDays_MealPlanDayId",
                    column: x => x.MealPlanDayId,
                    principalTable: "MealPlanDays",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_MealPlanProducts_Products_ProductId",
                    column: x => x.ProductId,
                    principalTable: "Products",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Restrict);
            });

        migrationBuilder.CreateIndex(
            name: "IX_MealPlanProducts_MealPlanDayId",
            table: "MealPlanProducts",
            column: "MealPlanDayId");

        migrationBuilder.CreateIndex(
            name: "IX_MealPlanProducts_ProductId",
            table: "MealPlanProducts",
            column: "ProductId");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "MealPlanProducts");
    }
}
