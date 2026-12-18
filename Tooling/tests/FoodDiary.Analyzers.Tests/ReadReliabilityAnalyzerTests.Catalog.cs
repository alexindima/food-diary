using System.Collections.Immutable;
using Microsoft.CodeAnalysis;

namespace FoodDiary.Analyzers.Tests;

public sealed partial class ReadReliabilityAnalyzerTests {
    [Theory]
    [InlineData("product.ReplaceImages(0);", CatalogEditingAnalyzer.CoverRuleId)]
    [InlineData("product.ReplaceImages(0, externalCoverUrl: null);", null)]
    [InlineData("product.ReplaceImages(1, url);", null)]
    [InlineData("other.ReplaceImages(0);", null)]
    [InlineData("RecipePublicationDraft.EditRevision();", CatalogEditingAnalyzer.RevisionRuleId)]
    [InlineData("System.Action issue = RecipePublicationDraft.EditRevision;", CatalogEditingAnalyzer.RevisionRuleId)]
    [InlineData("RecipePublicationDraft.WithPublication();", null)]
    public async Task CatalogEditingProtectsExternalCoversAndDraftTokensAsync(string body, string? rule) {
        ImmutableArray<Diagnostic> diagnostics = await AnalyzeEditingAsync(body);
        if (rule is null) {
            Assert.Empty(diagnostics);
        } else {
            Diagnostic diagnostic = Assert.Single(diagnostics);
            Assert.Equal(rule, diagnostic.Id);
            Assert.Equal(DiagnosticSeverity.Error, diagnostic.Severity);
        }
    }

    [Fact]
    public async Task CatalogEditingSkipsDisabledAndGeneratedCodeAsync() {
        const string invalid = "product.ReplaceImages(0); RecipePublicationDraft.EditRevision();";
        Assert.Empty(await AnalyzeEditingAsync(invalid, enabled: false));
        Assert.Empty(await AnalyzeEditingAsync(invalid, path: "Catalog.g.cs"));
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzeEditingAsync(
        string body, bool enabled = true, string path = "Catalog.cs") =>
        AnalyzeAsync(new CatalogEditingAnalyzer(), $$"""
            using FoodDiary.Modules.Products.Domain.Entities;
            using FoodDiary.Modules.Recipes.Application.Services;
            namespace FoodDiary.Modules.Products.Domain.Entities {
                public class Product { public void ReplaceImages(int images, string externalCoverUrl = null) {} }
            }
            namespace FoodDiary.Modules.Recipes.Application.Services {
                public static class RecipePublicationDraft {
                    public static void EditRevision() {}
                    public static void WithPublication() => EditRevision();
                }
            }
            namespace FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe {
                public class UpdateRecipeValuePreparer {
                    void Check() => RecipePublicationDraft.EditRevision();
                }
            }
            public class Other { public void ReplaceImages(int images) {} }
            public class Editor {
                public void Change(Product product, Other other, string url) { {{body}} }
            }
            """, enabled, path);
}
