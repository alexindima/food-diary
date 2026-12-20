using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class AddFacebookIdentity : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<string>(
            name: "FacebookAppId",
            table: "Users",
            type: "character varying(200)",
            maxLength: 200,
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "FacebookSubject",
            table: "Users",
            type: "character varying(255)",
            maxLength: 255,
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_Users_FacebookAppId_FacebookSubject",
            table: "Users",
            columns: ["FacebookAppId", "FacebookSubject"],
            unique: true,
            filter: "\"FacebookAppId\" IS NOT NULL AND \"FacebookSubject\" IS NOT NULL");

        migrationBuilder.AddCheckConstraint(
            name: "CK_Users_FacebookIdentity",
            table: "Users",
            sql: "(\"FacebookAppId\" IS NULL) = (\"FacebookSubject\" IS NULL)");
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropIndex(
            name: "IX_Users_FacebookAppId_FacebookSubject",
            table: "Users");

        migrationBuilder.DropCheckConstraint(
            name: "CK_Users_FacebookIdentity",
            table: "Users");

        migrationBuilder.DropColumn(
            name: "FacebookAppId",
            table: "Users");

        migrationBuilder.DropColumn(
            name: "FacebookSubject",
            table: "Users");
    }
}
