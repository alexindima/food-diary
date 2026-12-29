using System.Text.Json;
using System.Text.RegularExpressions;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

// Qualitative food sources only. These mappings never estimate the nutrient
// content of a logged food or count the proposed food in a day's totals.
internal sealed partial record WeeklyFoodAddition(string Key, string Ru, string En, string PreparedRu, string PreparedEn,
    string[] NameStarts, string[] Nutrients) {
    private const string Protein = "protein_g";
    private const string Fiber = "fiber_g";
    private const string VitaminC = "vitamin_c_mg";
    private const string Calcium = "calcium_mg";
    private const string Iron = "iron_mg";
    private const string Potassium = "potassium_mg";
    private const string Magnesium = "magnesium_mg";
    private const string B12 = "vitamin_b12_ug";

    // Food-source references: NIH ODS consumer fact sheets for vitamins C and B12,
    // iron, calcium, potassium and magnesium (https://ods.od.nih.gov/factsheets/list-all/).
    private static readonly WeeklyFoodAddition[] Foods = [
        new("frozen_vegetables", "замороженные овощи", "frozen vegetables",
            "приготовленную по инструкции овощную смесь", "frozen vegetables cooked according to the package instructions",
            ["овощ", "vegetabl", "veggie"], [Fiber]),
        new("bell_pepper", "сладкий перец", "bell pepper", "полоски сладкого перца", "sliced bell pepper",
            ["перец", "перц", "pepper", "capsicum"], [VitaminC, Fiber]),
        new("broccoli", "брокколи", "broccoli", "брокколи на пару", "steamed broccoli",
            ["брокколи", "broccoli"], [VitaminC, Fiber, Potassium, Calcium]),
        new("spinach", "шпинат", "spinach", "листья шпината", "spinach leaves",
            ["шпинат", "spinach"], [Fiber, Magnesium, Iron, Potassium]),
        new("tomato", "помидоры", "tomatoes", "дольки помидора", "tomato wedges",
            ["помидор", "томат", "tomato"], [VitaminC, Fiber, Potassium]),
        new("chickpeas", "нут", "chickpeas", "промытый консервированный нут", "rinsed canned chickpeas",
            ["нут", "chickpea", "garbanzo"], [Fiber, Protein, Magnesium, Iron]),
        new("lentils", "чечевица", "lentils", "отварную чечевицу", "cooked lentils",
            ["чечевиц", "lentil"], [Fiber, Protein, Magnesium, Iron, Potassium]),
        new("egg", "яйцо", "egg", "нарезанное варёное яйцо", "a sliced hard-boiled egg",
            ["яйц", "яиц", "омлет", "egg", "omelet"], [Protein, B12]),
        new("chicken", "курица", "chicken", "кусочки запечённой курицы", "pieces of cooked chicken",
            ["куриц", "курин", "chicken"], [Protein, B12, Iron, Potassium]),
        new("yogurt", "натуральный йогурт", "plain yogurt", "натуральный йогурт", "plain yogurt",
            ["йогурт", "yogurt", "yoghurt"], [Protein, Calcium, B12, Potassium, Magnesium]),
        new("pumpkin_seeds", "тыквенные семечки", "pumpkin seeds", "несолёные тыквенные семечки", "unsalted pumpkin seeds",
            ["семеч", "семен", "seeds", "pepita"], [Magnesium, Iron, Fiber]),
        new("berries", "ягоды", "berries", "свежие ягоды", "fresh berries",
            ["ягод", "клубник", "черник", "голубик", "малин", "berries", "berry", "strawberr", "blueberr", "raspberr"], [Fiber]),
        new("banana", "банан", "banana", "ломтики банана", "sliced banana",
            ["банан", "banana"], [Fiber, Potassium]),
        new("orange", "апельсин", "orange", "дольки апельсина", "orange slices",
            ["апельсин", "orange"], [VitaminC, Fiber]),
    ];

    private bool Sweet => Key is "banana" or "orange" or "berries";
    private bool Savory => !Sweet && Key is not ("yogurt" or "pumpkin_seeds");

    public static WeeklyFoodAddition[]? Select(JsonElement keys, WeeklyMeal meal, WeeklyFact fact, string anchor, string method) {
        if (keys.ValueKind != JsonValueKind.Array || keys.GetArrayLength() is < 1 or > 2 ||
            method is not ("side" or "topping" or "mix_in" or "less_seasoning")) {
            return null;
        }

        var result = new List<WeeklyFoodAddition>();
        foreach (JsonElement key in keys.EnumerateArray()) {
            if (key.ValueKind != JsonValueKind.String || Array.Find(Foods, item => key.ValueEquals(item.Key)) is not { } addition ||
                result.Contains(addition) || meal.Foods.Any(item => addition.AlreadyPresent(item.Name))) {
                return null;
            }
            result.Add(addition);
        }

        bool instant = InstantNoodles(anchor);
        bool savory = result.Exists(a => a.Savory);
        if ((result.Exists(a => a.Sweet) && (instant || savory)) ||
            (method is "less_seasoning" && (!instant || !savory || fact.Metric is "protein_g" or "fiber_g")) ||
            (fact.Kind is "micronutrient" && (fact.Metric is "sodium_mg") != (method is "less_seasoning"))) {
            return null;
        }
        if (fact.Kind is "micronutrient" or "daily_goal" && fact.Metric is not "sodium_mg" &&
            !result.Exists(a => a.Nutrients.Contains(fact.Metric, StringComparer.Ordinal))) {
            return null;
        }

        return [.. result];
    }

    private bool AlreadyPresent(string name) => Words().Split(name).Any(word =>
        NameStarts.Any(stem => word.StartsWith(stem, StringComparison.OrdinalIgnoreCase)));

    public static bool InstantNoodles(string name) => InstantLabel().IsMatch(name);

    [GeneratedRegex(@"[^\p{L}]+", RegexOptions.NonBacktracking, 100)]
    private static partial Regex Words();

    [GeneratedRegex(@"\A(?:доширак|роллтон|лапша быстрого приготовления|instant (?:ramen|noodles)|cup noodles|doshirak)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 100)]
    private static partial Regex InstantLabel();
}
