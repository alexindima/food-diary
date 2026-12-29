using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class MealPlanIngredientGraphTests {
    [Fact]
    public void Expand_SharedChildAtDifferentDepths_SumsMeasuredUsesAndRepeatsNotes() {
        var salt = new MealPlanRecipeIngredientSnapshot(ProductId: null, 10, "Salt", MeasurementUnit.G, Category: null);
        var note = new MealPlanRecipeIngredientSnapshot(ProductId: null, 0, "Pepper", BaseUnit: null, Category: null) { IsText = true, AmountText = "to taste" };
        MealPlanRecipeNode child = Node([salt, note], []) with { Servings = 2 };
        MealPlanRecipeNode branch = Node([], [new(child.Id, 3, PublicName: null, PublicUnit: null)]);
        MealPlanRecipeNode root = Node([], [new(child.Id, 1, PublicName: null, PublicUnit: null), new(branch.Id, 2, PublicName: null, PublicUnit: null)]);

        MealPlanRecipeSnapshot snapshot = Expand(root, branch, child);

        Assert.Equal(RecipeIngredientStatus.Complete, snapshot.IngredientStatus);
        Assert.Collection(snapshot.Ingredients,
            item => Assert.Equal(salt with { Amount = 35 }, item),
            item => Assert.Equal(note, item),
            item => Assert.Equal(note, item));
    }

    [Fact]
    public void Expand_InaccessibleChild_UsesOnlyTheExplicitPublishedDescription() {
        MealPlanRecipeNode root = Node([], [
            new(RecipeId.New(), 2, "Published", "ml"),
            new(RecipeId.New(), 1, PublicName: null, "g"),
        ]);

        MealPlanRecipeSnapshot snapshot = Expand(root);

        Assert.Equal(new MealPlanRecipeIngredientSnapshot(ProductId: null, 2, "Published", MeasurementUnit.Ml, Category: null, "ml"),
            Assert.Single(snapshot.Ingredients));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Expand_CyclicOrTruncatedGraph_ExposesNoPartialIngredients(bool cycle) {
        MealPlanRecipeNode recipe = Node([new(ProductId: null, 1, "Salt", MeasurementUnit.G, Category: null)], []);
        if (cycle) {
            recipe = recipe with { NestedRecipes = [new(recipe.Id, 1, PublicName: null, PublicUnit: null)] };
        }

        MealPlanRecipeSnapshot snapshot = MealPlanIngredientGraph.Expand([recipe.Id],
            new Dictionary<RecipeId, MealPlanRecipeNode> { [recipe.Id] = recipe }, exceeded: !cycle, CancellationToken.None)[recipe.Id];

        Assert.Equal(RecipeIngredientStatus.GraphLimitExceeded, snapshot.IngredientStatus);
        Assert.Empty(snapshot.Ingredients);
    }

    [Fact]
    public void Expand_FlagsHiddenIngredientsWithoutLeakingPrivateNamesOrChangingVisibleRows() {
        MealPlanRecipeNode hidden = Node([], []) with { HasHiddenIngredients = true };
        MealPlanRecipeNode root = Node([], [new(hidden.Id, 1, PublicName: null, PublicUnit: null)]);
        MealPlanRecipeSnapshot inaccessible = Expand(root);
        Assert.True(inaccessible.HasHiddenIngredients);
        Assert.Empty(inaccessible.Ingredients);
        MealPlanRecipeSnapshot hiddenProduct = Expand(root, hidden);
        Assert.True(hiddenProduct.HasHiddenIngredients);
        Assert.Empty(hiddenProduct.Ingredients);
        Assert.False(Expand(root, hidden with { HasHiddenIngredients = false }).HasHiddenIngredients);
    }

    [Fact]
    public void Expand_Cancelled_StopsBeforeReadingRoots() {
        using var cancellation = new CancellationTokenSource();
        cancellation.Cancel();

        Assert.Throws<OperationCanceledException>(() => MealPlanIngredientGraph.Expand([RecipeId.New()],
            new Dictionary<RecipeId, MealPlanRecipeNode>(), exceeded: false, cancellation.Token));
    }

    private static MealPlanRecipeNode Node(MealPlanRecipeIngredientSnapshot[] ingredients, NestedRecipeServing[] children) =>
        new(RecipeId.New(), "Dish", 1, TotalCalories: null, TotalProteins: null, TotalFats: null, TotalCarbs: null,
            ingredients, children);

    private static MealPlanRecipeSnapshot Expand(MealPlanRecipeNode root, params MealPlanRecipeNode[] children) =>
        MealPlanIngredientGraph.Expand([root.Id], children.Append(root).ToDictionary(recipe => recipe.Id),
            exceeded: false, CancellationToken.None)[root.Id];
}
