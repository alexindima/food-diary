using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations {
    /// <inheritdoc />
    [ExcludeFromCodeCoverage]
    public partial class AddAdminMcpQaAccounts : Migration {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder) {
            migrationBuilder.CreateTable(
                name: "AdminMcpQaAccounts",
                columns: table => new {
                    Slot = table.Column<int>(type: "integer", nullable: false),
                    OperationId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorUserId = table.Column<Guid>(type: "uuid", nullable: true),
                    UserId = table.Column<Guid>(type: "uuid", nullable: true),
                    Email = table.Column<string>(type: "character varying(96)", maxLength: 96, nullable: false),
                    ExpiresAtUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    AppliedAtUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                },
                constraints: table => {
                    table.PrimaryKey("PK_AdminMcpQaAccounts", x => x.Slot);
                    table.CheckConstraint("CK_AdminMcpQaAccounts_AppliedAccount", "(\"UserId\" IS NULL) = (\"AppliedAtUtc\" IS NULL)");
                    table.CheckConstraint("CK_AdminMcpQaAccounts_Slot", "\"Slot\" BETWEEN 1 AND 8");
                    table.ForeignKey(
                        name: "FK_AdminMcpQaAccounts_Users_ActorUserId",
                        column: x => x.ActorUserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_AdminMcpQaAccounts_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_AdminMcpQaAccounts_ActorUserId",
                table: "AdminMcpQaAccounts",
                column: "ActorUserId");

            migrationBuilder.CreateIndex(
                name: "IX_AdminMcpQaAccounts_OperationId",
                table: "AdminMcpQaAccounts",
                column: "OperationId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_AdminMcpQaAccounts_UserId",
                table: "AdminMcpQaAccounts",
                column: "UserId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) {
            migrationBuilder.DropTable(
                name: "AdminMcpQaAccounts");
        }
    }
}
