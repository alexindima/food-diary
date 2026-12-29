using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

internal static class WeeklyReportRequest {
    public static object Build(string model, string system, string data, string schema = WeeklyReportFormat.Version) => new {
        model,
        store = false,
        max_output_tokens = WeeklyReportFormat.MaxOutputTokens,
        input = new[] { Message("system", system), Message("user", data) },
        text = WeeklyReportFormat.Build(schema),
    };

    private static object Message(string role, string text) =>
        new { role, content = new[] { new { type = "input_text", text } } };

    public static string Sample(string locale) => $$"""
        {"locale":"{{locale}}","period":"weekly","coverage":{"level":"limited","loggedDays":4,"comparableDays":0},
        "metrics":["kcal","protein_g","fat_g","carbs_g","fiber_g"],
        "days":[{"day":1,"meals":[["08:30","breakfast",[300,12,8,45,null],[["Toast",80,"g"],["Кефир",180,"ml"]]]]},
        {"day":2,"meals":[["08:00","breakfast",[300,12,8,45,null],[["Toast",80,"g"],["Кефир",180,"ml"]]]]},
        {"day":3,"meals":[["09:00","breakfast",[200,8,4,30,null],[["Toast",80,"g"]]]]},
        {"day":4,"meals":[["08:15","breakfast",[200,8,4,30,null],[["Toast",80,"g"]]]]}],
        "facts":[{"id":"f1","kind":"repeated_food","days":[1,2,3,4],"subject":"Toast"}]}
        """;
}
