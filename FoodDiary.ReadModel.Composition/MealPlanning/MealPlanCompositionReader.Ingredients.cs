using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.ReadModel.Composition.MealPlanning;

public sealed partial class MealPlanCompositionReader {
    private sealed class IngredientExpansion(
        IReadOnlyDictionary<RecipeId, RecipeShoppingData> recipes, CancellationToken cancellationToken) {
        private readonly List<RecipeShoppingData> _postOrder = [];
        private readonly List<(RecipeId Owner, MealPlanRecipeIngredientSnapshot Item)> _rows = [];
        private readonly List<MealPlanRecipeIngredientSnapshot> _text = [];
        private readonly Dictionary<RecipeId, (int Start, int Count, int Height)?> _subtrees = [];

        public MealPlanRecipeSnapshot Expand(RecipeShoppingData root, ref int remainingWork) {
            RecipeIngredientStatus status = Visit(root, 1, ref remainingWork);
            if (status != RecipeIngredientStatus.Complete) {
                return root.Snapshot([], status);
            }

            // Reverse postorder puts every parent before its children, including shared descendants
            // reached at different depths. Each edge contributes once to the child's total factor.
            var factors = new Dictionary<RecipeId, double> { [root.Id] = 1 };
            for (int index = _postOrder.Count - 1; index >= 0; index--) {
                cancellationToken.ThrowIfCancellationRequested();
                RecipeShoppingData recipe = _postOrder[index];
                double factor = factors[recipe.Id];
                foreach (NestedRecipeServing nested in recipe.NestedRecipes) {
                    if (recipes.TryGetValue(nested.Id, out RecipeShoppingData? child)) {
                        double contribution = factor * nested.Servings / Math.Max(1, child.Servings);
                        factors[child.Id] = factors.GetValueOrDefault(child.Id) + contribution;
                    }
                }
            }

            var ingredients = new MealPlanRecipeIngredientSnapshot[_rows.Count];
            for (int index = 0; index < _rows.Count; index++) {
                cancellationToken.ThrowIfCancellationRequested();
                (RecipeId owner, MealPlanRecipeIngredientSnapshot item) = _rows[index];
                ingredients[index] = item.IsText ? item : item with { Amount = item.Amount * factors[owner] };
            }
            return root.Snapshot(ingredients, RecipeIngredientStatus.Complete);
        }

        private RecipeIngredientStatus Visit(RecipeShoppingData recipe, int level, ref int remainingWork) {
            cancellationToken.ThrowIfCancellationRequested();
            if (level > MaximumLevels) {
                return RecipeIngredientStatus.GraphLimitExceeded;
            }
            if (!_subtrees.TryAdd(recipe.Id, value: null)) {
                // A null entry is a back edge. A cached child can be reached by a deeper
                // path than the one on which it was first loaded.
                return _subtrees[recipe.Id] is { } subtree && level + subtree.Height - 1 <= MaximumLevels
                    ? RepeatText(recipe.Id, (subtree.Start, subtree.Count), ref remainingWork)
                    : RecipeIngredientStatus.GraphLimitExceeded;
            }

            remainingWork -= 1 + recipe.Ingredients.Length + recipe.NestedRecipes.Length;
            if (remainingWork < 0) {
                return RecipeIngredientStatus.GraphLimitExceeded;
            }
            int start = _text.Count;
            int height = 1;
            foreach (MealPlanRecipeIngredientSnapshot item in recipe.Ingredients) {
                if (item.IsText) {
                    if (_text.Count == ShoppingList.MaximumItemCount) {
                        return RecipeIngredientStatus.TooManyItems;
                    }
                    _text.Add(item);
                }
                _rows.Add((recipe.Id, item));
            }

            foreach (NestedRecipeServing nested in recipe.NestedRecipes) {
                if (recipes.TryGetValue(nested.Id, out RecipeShoppingData? child)) {
                    RecipeIngredientStatus status = Visit(child, level + 1, ref remainingWork);
                    if (status != RecipeIngredientStatus.Complete) {
                        return status;
                    }
                    height = Math.Max(height, 1 + _subtrees[child.Id]!.Value.Height);
                } else if (!string.IsNullOrWhiteSpace(nested.PublicName)) {
                    // An inaccessible child may only contribute its explicitly published description.
                    _rows.Add((recipe.Id, new MealPlanRecipeIngredientSnapshot(ProductId: null, nested.Servings,
                        nested.PublicName, ParsePublicUnit(nested.PublicUnit), Category: null, nested.PublicUnit)));
                }
            }
            _subtrees[recipe.Id] = (start, _text.Count - start, height);
            _postOrder.Add(recipe);
            return RecipeIngredientStatus.Complete;
        }

        private RecipeIngredientStatus RepeatText(RecipeId id, (int Start, int Count) range, ref int remainingWork) {
            // Literal notes occur once per use, in traversal order. Replay only those notes,
            // without walking the subtree or enumerating any of its numeric paths again.
            if (_text.Count + range.Count > ShoppingList.MaximumItemCount) {
                return RecipeIngredientStatus.TooManyItems;
            }
            remainingWork -= range.Count;
            if (remainingWork < 0) {
                return RecipeIngredientStatus.GraphLimitExceeded;
            }
            for (int index = range.Start; index < range.Start + range.Count; index++) {
                MealPlanRecipeIngredientSnapshot item = _text[index];
                _rows.Add((id, item));
                _text.Add(item);
            }
            return RecipeIngredientStatus.Complete;
        }
    }
}
