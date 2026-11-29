using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations {
    /// <inheritdoc />
    [ExcludeFromCodeCoverage]
    public partial class AddAdminMcpOperations : Migration {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder) {
            migrationBuilder.CreateTable(
                name: "AdminMcpOperations",
                columns: table => new {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    TargetUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    TargetEmail = table.Column<string>(type: "text", nullable: true),
                    TargetWasActive = table.Column<bool>(type: "boolean", nullable: false),
                    TargetSecurityVersion = table.Column<long>(type: "bigint", nullable: false),
                    TargetManualPremiumEndsAtUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    PremiumEndsAtUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ExpiresAtUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    AppliedAtUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    IsStale = table.Column<bool>(type: "boolean", nullable: false),
                },
                constraints: table => {
                    table.PrimaryKey("PK_AdminMcpOperations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_AdminMcpOperations_Users_ActorUserId",
                        column: x => x.ActorUserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_AdminMcpOperations_Users_TargetUserId",
                        column: x => x.TargetUserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_AdminMcpOperations_ActorUserId",
                table: "AdminMcpOperations",
                column: "ActorUserId");

            migrationBuilder.CreateIndex(
                name: "IX_AdminMcpOperations_ExpiresAtUtc_Id",
                table: "AdminMcpOperations",
                columns: ["ExpiresAtUtc", "Id"],
                filter: "\"AppliedAtUtc\" IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_AdminMcpOperations_TargetUserId",
                table: "AdminMcpOperations",
                column: "TargetUserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) {
            migrationBuilder.DropTable(
                name: "AdminMcpOperations");
        }
    }
}
