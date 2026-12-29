using System.Globalization;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal static class WeeklyQualityText {
    public static object Describe(WeeklyDiary diary, WeeklyFact fact, WeeklyDay day, WeeklyMeal meal, string food,
        string method, WeeklyFoodAddition[] additions) {
        bool ru = diary.Locale is "ru";
        var culture = CultureInfo.GetCultureInfo(diary.Locale);
        string title = Heading(day, meal, food, culture, ru);
        string observation = Observation(fact, diary.LoggedDays, culture, ru);
        string action = Action(method, additions, ru);
        string reason = Benefit(fact, method, additions, ru);
        return new {
            title,
            description = string.Join(" ", observation, action, reason),
            suggestedFoods = additions.Select(item => ru ? item.Ru : item.En).ToArray(),
            targetDays = (int?)null,
            evidenceIds = new[] { fact.Id },
        };
    }

    private static string Heading(WeeklyDay day, WeeklyMeal meal, string food, CultureInfo culture, bool ru) {
        string type = meal.Type switch {
            "Breakfast" => ru ? "Завтрак" : "Breakfast",
            "Lunch" => ru ? "Обед" : "Lunch",
            "Dinner" => ru ? "Ужин" : "Dinner",
            "Snack" => ru ? "Перекус" : "Snack",
            _ => ru ? "Приём пищи" : "Meal",
        };
        string weekday = culture.DateTimeFormat.GetDayName(day.Weekday);
        string when = $"{weekday}, {meal.Time.ToString("HH:mm", culture)}";
        // Never echo the raw label, even in a title. Use the exact meal time as a
        // safe reference when the anchor does not have a known local name.
        string name = food.ToUpperInvariant() switch {
            _ when WeeklyFoodAddition.InstantNoodles(food) => ru ? "Лапша быстрого приготовления" : "Instant noodles",
            "КАША" or "PORRIDGE" => ru ? "Каша" : "Porridge",
            "ОВСЯНКА" or "ОВСЯНАЯ КАША" or "OATMEAL" or "OATS" => ru ? "Овсянка" : "Oatmeal",
            "ПАСТА" or "МАКАРОНЫ" or "PASTA" => ru ? "Паста" : "Pasta",
            "РИС" or "RICE" => ru ? "Рис" : "Rice",
            "САЛАТ" or "SALAD" => ru ? "Салат" : "Salad",
            "ОМЛЕТ" or "OMELETTE" or "OMELET" => ru ? "Омлет" : "Omelet",
            "СУП" or "SOUP" => ru ? "Суп" : "Soup",
            "ТОСТ" or "TOAST" => ru ? "Тост" : "Toast",
            "БУТЕРБРОД" or "СЭНДВИЧ" or "SANDWICH" => ru ? "Бутерброд" : "Sandwich",
            "ЙОГУРТ" or "YOGURT" or "YOGHURT" => ru ? "Йогурт" : "Yogurt",
            "ТВОРОГ" or "COTTAGE CHEESE" => ru ? "Творог" : "Cottage cheese",
            _ => type,
        };
        return $"{name} · {when}";
    }

    private static string Observation(WeeklyFact fact, int logged, CultureInfo culture, bool ru) {
        string days = fact.Days.Length.ToString(culture);
        if (fact.Kind is "repeated_food") {
            return ru
                ? $"Этот продукт встречался в записях за {days} из {logged.ToString(culture)} дней."
                : $"You logged this food on {days} of {logged.ToString(culture)} days with entries.";
        }
        if (fact.Kind is "meal_count") {
            return ru ? "Попробуйте новый вариант привычного блюда." : "Try a variation of this familiar meal.";
        }
        string nutrient = fact.Metric switch {
            "protein_g" => ru ? "белку" : "protein",
            "fiber_g" => ru ? "клетчатке" : "fiber",
            "vitamin_c_mg" => ru ? "витамину C" : "vitamin C",
            "vitamin_b12_ug" => ru ? "витамину B12" : "vitamin B12",
            "iron_mg" => ru ? "железу" : "iron",
            "calcium_mg" => ru ? "кальцию" : "calcium",
            "magnesium_mg" => ru ? "магнию" : "magnesium",
            "potassium_mg" => ru ? "калию" : "potassium",
            _ => ru ? "натрию" : "sodium",
        };
        string sample = fact.Days.Length == 4 ? "4 дня" : $"{days} дней";
        if (fact.Kind is "daily_goal") {
            return ru ? $"Судя по записям за {sample}, среднее по {nutrient} ниже вашей цели."
                : $"Your average logged {nutrient} over {days} days was below your goal.";
        }
        string direction = fact.Metric switch {
            "sodium_mg" => ru ? "выше" : "above",
            _ => ru ? "ниже" : "below",
        };
        return ru ? $"Среднее по {nutrient} за {sample} с данными {direction} справочного значения."
            : $"Your average logged {nutrient} over {days} days was {direction} the reference value.";
    }

    private static string Action(string method, WeeklyFoodAddition[] additions, bool ru) {
        string foods = string.Join(ru ? " и " : " and ", additions.Select(item => ru ? item.PreparedRu : item.PreparedEn));
        return method switch {
            "less_seasoning" => ru ? $"Если есть пакетик приправы, используйте только часть. Добавьте в лапшу {foods}."
                : $"If the noodles come with seasoning, use just some of the packet. Stir in {foods}.",
            "topping" => ru ? $"Выложите сверху {foods}." : $"Top the dish with {foods}.",
            "side" => ru ? $"Подайте отдельно {foods}." : $"Serve {foods} on the side.",
            _ => ru ? $"Добавьте в готовое блюдо {foods}." : $"Stir {foods} into the finished dish.",
        };
    }

    private static string Benefit(WeeklyFact fact, string method, WeeklyFoodAddition[] additions, bool ru) {
        if (method is "less_seasoning") {
            return ru ? "Так в блюдо попадёт меньше соли из приправы." : "This uses less salt from the seasoning.";
        }
        bool Includes(string nutrient) => additions.Any(a => a.Nutrients.Contains(nutrient, StringComparer.Ordinal));
        if (fact.Metric is "iron_mg" or "vitamin_c_mg" && Includes("iron_mg") && Includes("vitamin_c_mg") &&
            additions.All(a => a.Key is not "chicken")) {
            return ru ? "Витамин C помогает усваивать железо из растительных продуктов."
                : "Vitamin C helps your body absorb iron from plant foods.";
        }
        if (fact.Kind is "micronutrient") {
            WeeklyFoodAddition source = additions.First(a => a.Nutrients.Contains(fact.Metric, StringComparer.Ordinal));
            (string name, string english) = fact.Metric switch {
                "vitamin_c_mg" => ("витамина C", "vitamin C"),
                "vitamin_b12_ug" => ("витамина B12", "vitamin B12"),
                "calcium_mg" => ("кальция", "calcium"),
                "iron_mg" => ("железа", "iron"),
                "magnesium_mg" => ("магния", "magnesium"),
                "potassium_mg" => ("калия", "potassium"),
                _ => throw new InvalidOperationException("Unsupported micronutrient."),
            };
            return ru ? $"{char.ToUpperInvariant(source.Ru[0])}{source.Ru[1..]} — источник {name}."
                : $"You can get {english} from {source.En}.";
        }
        if (Includes("fiber_g") && Includes("protein_g")) {
            return ru ? "Так вы добавите к приёму пищи и белок, и клетчатку."
                : "This adds both protein and fiber to the meal.";
        }
        if (Includes("protein_g")) {
            return ru ? "Это дополнительный источник белка." : "This adds a source of protein.";
        }
        return ru ? "Так в приёме пищи будет больше клетчатки." : "This adds fiber to the meal.";
    }
}
