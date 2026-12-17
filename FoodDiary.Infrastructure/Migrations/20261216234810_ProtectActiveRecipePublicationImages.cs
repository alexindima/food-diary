using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class ProtectActiveRecipePublicationImages : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<Guid>(
            name: "ActiveAssetId",
            table: "RecipePublicationImageReferences",
            type: "uuid",
            nullable: true);

        // Historical references can legitimately outlive a deleted image. Never silently
        // discard an author's current draft or mark a missing current image as historical.
        migrationBuilder.Sql("""
            DO $active_images$
            BEGIN
                IF EXISTS (
                    SELECT 1
                    FROM "RecipePublicationImageReferences" AS i
                    JOIN "RecipePublicationRevisions" AS r ON r."Id" = i."RevisionId"
                    LEFT JOIN "ImageAssets" AS a ON a."Id" = i."AssetId"
                    WHERE r."IsCurrent" AND a."Id" IS NULL
                ) THEN
                    RAISE EXCEPTION 'Current recipe publication references a missing image'
                        USING HINT = 'Run the active publication image preflight in docs/backend/BACKEND_MIGRATION_SAFETY.md before retrying.';
                END IF;
            END;
            $active_images$;

            UPDATE "RecipePublicationImageReferences" AS i
            SET "ActiveAssetId" = i."AssetId"
            FROM "RecipePublicationRevisions" AS r
            WHERE r."Id" = i."RevisionId" AND r."IsCurrent";
            """);

        migrationBuilder.CreateIndex(
            name: "IX_RecipePublicationImageReferences_ActiveAssetId",
            table: "RecipePublicationImageReferences",
            column: "ActiveAssetId");

        migrationBuilder.AddCheckConstraint(
            name: "CK_RecipePublicationImages_ActiveAsset",
            table: "RecipePublicationImageReferences",
            sql: "\"ActiveAssetId\" IS NULL OR \"ActiveAssetId\" = \"AssetId\"");

        migrationBuilder.AddForeignKey(
            name: "FK_RecipePublicationImages_ActiveAsset",
            table: "RecipePublicationImageReferences",
            column: "ActiveAssetId",
            principalTable: "ImageAssets",
            principalColumn: "Id");
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropForeignKey(
            name: "FK_RecipePublicationImages_ActiveAsset",
            table: "RecipePublicationImageReferences");

        migrationBuilder.DropIndex(
            name: "IX_RecipePublicationImageReferences_ActiveAssetId",
            table: "RecipePublicationImageReferences");

        migrationBuilder.DropCheckConstraint(
            name: "CK_RecipePublicationImages_ActiveAsset",
            table: "RecipePublicationImageReferences");

        migrationBuilder.DropColumn(
            name: "ActiveAssetId",
            table: "RecipePublicationImageReferences");
    }
}
