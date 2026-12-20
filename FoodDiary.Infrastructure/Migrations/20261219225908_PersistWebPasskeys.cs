using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class PersistWebPasskeys : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "PasskeyChallenges",
            columns: table => new {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                ExpiresAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table => table.PrimaryKey("PK_PasskeyChallenges", x => x.Id));

        migrationBuilder.CreateTable(
            name: "UserPasskeys",
            columns: table => new {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                Slot = table.Column<int>(type: "integer", nullable: false),
                CredentialId = table.Column<string>(type: "character varying(1364)", maxLength: 1364, nullable: false),
                PublicKey = table.Column<byte[]>(type: "bytea", nullable: false),
                SignatureCounter = table.Column<long>(type: "bigint", nullable: false),
                Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                LastUsedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
            },
            constraints: table => {
                table.PrimaryKey("PK_UserPasskeys", x => x.Id);
                table.CheckConstraint("CK_UserPasskeys_Slot", "\"Slot\" BETWEEN 1 AND 10");
                table.ForeignKey(
                    name: "FK_UserPasskeys_Users_UserId",
                    column: x => x.UserId,
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_PasskeyChallenges_ExpiresAtUtc",
            table: "PasskeyChallenges",
            column: "ExpiresAtUtc");

        migrationBuilder.CreateIndex(
            name: "IX_UserPasskeys_CredentialId",
            table: "UserPasskeys",
            column: "CredentialId",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_UserPasskeys_UserId_Slot",
            table: "UserPasskeys",
            columns: ["UserId", "Slot"],
            unique: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "PasskeyChallenges");

        migrationBuilder.DropTable(
            name: "UserPasskeys");
    }
}
