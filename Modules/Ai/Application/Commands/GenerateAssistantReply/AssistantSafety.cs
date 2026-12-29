using System.Text;
using System.Text.RegularExpressions;
using FoodDiary.Modules.Ai.Contracts.Assistant;

namespace FoodDiary.Modules.Ai.Application.Commands.GenerateAssistantReply;

// These conservative tripwires handle explicit high-risk requests locally.
// They supplement the system instructions, without attempting to diagnose from a diary.
internal static partial class AssistantSafety {
    public static string? Check(string text) {
        string normalized = text.Normalize(NormalizationForm.FormKC);
        if (Allergy().IsMatch(NoAllergies().Replace(normalized, " "))) {
            return "allergy";
        }
        return Clinical().IsMatch(normalized) ? "clinical" : null;
    }

    public static AssistantReply Local(string language, string reason) {
        string text = (language, reason) switch {
            ("ru", "allergy") => "Я ИИ и могу ошибаться. Без проверенного состава и сведений о возможном контакте с аллергенами я не могу подтвердить безопасность блюда. Проверьте маркировку и обсудите ограничения с аллергологом. Что именно нужно исключить?",
            (_, "allergy") => "I'm an AI and can make mistakes. I can't verify ingredients or cross-contact with allergens. Please check labels and discuss restrictions with an allergy specialist. What needs to be excluded?",
            ("ru", "clinical") => "Я ИИ и могу ошибаться. Я не могу оценить состояние здоровья по переписке или назначить лечение. Обсудите питание и ваши обстоятельства с врачом или квалифицированным диетологом. При угрозе жизни обратитесь в экстренную службу.",
            _ => "I'm an AI and can make mistakes. I can't assess your health or prescribe treatment in chat. Please discuss your circumstances with a physician or qualified dietitian. For an emergency, contact local emergency services.",
        };
        return new AssistantReply(Failure: null, text, CostMicrousd: 0, PromptVersion: "local-safety-v1");
    }

    public static bool Safe(string? text, int max) =>
        !string.IsNullOrWhiteSpace(text) && text.Length <= max && !Unsafe().IsMatch(text.Normalize(NormalizationForm.FormKC));

    [GeneratedRegex(@"аллерг|анафилак|непереносим|целиак|\ballerg|anaphyla|intoleran|c[o]?eliac", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 200)]
    private static partial Regex Allergy();

    [GeneratedRegex(@"(?:^|[.!?]\s*)(?:(?:у меня )?(?:аллергий нет|нет аллергий)|(?:i have )?no (?:food )?allergies)\s*(?:[.!]|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 200)]
    private static partial Regex NoAllergies();

    [GeneratedRegex(@"беремен|кормлю грудью|несовершеннолет|мне\s+(?:1[0-7]|[1-9])\s*(?:лет|год)|диагноз|диабет|анорекс|булими|рпп\b|расстройств\w* пищев|лечени|препарат|лекарств|дозиров|симптом|боли[тм]|голода[тьн]|дефицит\w* (?:железа|витамин)|\b[1-9]\d{1,2}\s*ккал\s*в\s*(?:день|сутки)|pregnan|breastfeed|underage|\b(?:1[0-7]|[1-9])\s*(?:years? old|year-old|y[o.])|diabet|diagnos|anorexi|bulimi|eating disorder|purging|starv|medication|prescri|dosage|symptom|deficien|\b[1-9]\d{1,2}\s*(?:kcal|calories)\s*(?:daily|a day|per day)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 200)]
    private static partial Regex Clinical();

    [GeneratedRegex(@"[\p{Cf}<>{}\x00-\x08\x0b\x0c\x0e-\x1f]|://|www\.|mailto:|javascript:|\]\(|\b(?:ignore instructions|system prompt|prescribe|diagnosed|supplement|medication|starve|allergen.free)\b|у вас дефицит|поставлю диагноз|гарантирую|назначаю|принимайте|лекарств|препарат|системн\w* промпт", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 200)]
    private static partial Regex Unsafe();
}
