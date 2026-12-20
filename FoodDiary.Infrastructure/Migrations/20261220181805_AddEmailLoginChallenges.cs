using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddEmailLoginChallenges : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "EmailLoginChallenges",
            columns: table => new {
                EmailHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                ChallengeId = table.Column<Guid>(type: "uuid", nullable: false),
                ProtectedProof = table.Column<string>(type: "text", nullable: false),
                ExpiresAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                ResendAfterUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                AttemptsLeft = table.Column<int>(type: "integer", nullable: false),
                WindowEndsAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                Sends = table.Column<int>(type: "integer", nullable: false),
            },
            constraints: table => table.PrimaryKey("PK_EmailLoginChallenges", x => x.EmailHash));

        migrationBuilder.CreateIndex(
            name: "IX_EmailLoginChallenges_WindowEndsAtUtc",
            table: "EmailLoginChallenges",
            column: "WindowEndsAtUtc");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "EmailLoginChallenges");
    }
}
