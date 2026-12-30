import type { IngredientFormValues, StepFormValues } from './recipe-manage.types';
import { createRecipeIngredientValue, createRecipeStepValue } from './recipe-manage-form.mapper';

export type RecipeImportDraft = {
    comment: string | null;
    description: string | null;
    name: string;
    steps: StepFormValues[];
};

type RecipeImportDraftInput = {
    existingIngredients: readonly IngredientFormValues[];
    ingredientsLabel: string;
    sourceLabel: string;
    sourceUrl: string;
    text: string;
};

type RecipeImportSections = {
    ingredients: string[];
    notes: string[];
    steps: string[];
};

const sectionHeadings: Readonly<Partial<Record<string, keyof RecipeImportSections>>> = {
    ingredients: 'ingredients',
    ингредиенты: 'ingredients',
    состав: 'ingredients',
    steps: 'steps',
    instructions: 'steps',
    directions: 'steps',
    method: 'steps',
    шаги: 'steps',
    приготовление: 'steps',
    'способ приготовления': 'steps',
    заметки: 'notes',
    notes: 'notes',
};

export function parseRecipeImportDraft(input: RecipeImportDraftInput): RecipeImportDraft | null {
    const sourceUrl = input.sourceUrl.trim();
    const lines = getImportLines(input.text);

    if (lines.length === 0 && sourceUrl.length === 0) {
        return null;
    }

    const hasTitle = lines[0] !== undefined && importHeading(lines[0], input.ingredientsLabel) === undefined;
    const name = hasTitle ? (lines[0] ?? '') : sourceUrl;
    const sections = splitImportSections(hasTitle ? lines.slice(1) : lines, input.ingredientsLabel);
    return buildParsedDraft(input, sections, name, lines.length === 0);
}

function buildParsedDraft(input: RecipeImportDraftInput, sections: RecipeImportSections, name: string, empty: boolean): RecipeImportDraft {
    const sourceUrl = input.sourceUrl.trim();
    const ingredients = sections.ingredients.map(parseImportedIngredient);
    const plainInstructions = sections.steps.length === 0 && ingredients.length === 0;
    const stepLines = plainInstructions ? sections.notes : sections.steps;

    return {
        name,
        description: !plainInstructions && sections.notes.length > 0 ? sections.notes.join('\n\n') : null,
        comment: sourceUrl.length > 0 ? `${input.sourceLabel}: ${sourceUrl}` : null,
        steps: buildImportSteps(stepLines, empty ? sourceUrl : '', [...input.existingIngredients, ...ingredients]),
    };
}

function getImportLines(text: string): string[] {
    return text
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0);
}

function importHeading(line: string, ingredientsLabel: string): keyof RecipeImportSections | undefined {
    const key = line
        .toLowerCase()
        .replace(/^#+\s*/, '')
        .replace(/:$/, '')
        .trim();
    if (key === ingredientsLabel.toLowerCase()) {
        return 'ingredients';
    }
    return Object.hasOwn(sectionHeadings, key) ? sectionHeadings[key] : undefined;
}

function splitImportSections(lines: readonly string[], ingredientsLabel: string): RecipeImportSections {
    const sections: RecipeImportSections = { ingredients: [], steps: [], notes: [] };
    let activeSection: keyof RecipeImportSections = 'notes';

    for (const line of lines) {
        const heading = importHeading(line, ingredientsLabel);
        if (heading !== undefined) {
            activeSection = heading;
            continue;
        }

        sections[activeSection].push(line);
    }

    return sections;
}

// Extract a quantity only at an edge. Numbers in names such as "Творог 5%" are not quantities.
const ingredientAmount =
    /(?:^|\s)(?:\d+\s+\d+\/\d+|\d+[.,/]\d+|\d+|[¼½¾])\s*(?:кг|гр?|мл|л|шт|ст\.\s*л|ч\.\s*л|стакан(?:а|ов)?|kg|g|ml|l|pcs?|cups?|tsp|tbsp|oz|lb)\.?(?=\s|$)/giu;

function parseImportedIngredient(line: string): IngredientFormValues {
    const text = line.replace(/^(?:[-*•]|\d+[.)])\s+/u, '').trim();
    for (const match of text.matchAll(ingredientAmount)) {
        const start = match.index;
        const end = start + match[0].length;
        if (start !== 0 && end !== text.length) {
            continue;
        }
        const name = (start === 0 ? text.slice(end) : text.slice(0, start)).trim().replaceAll(/^[-–—:,]\s*|\s*[-–—:,]$/gu, '');
        if (name.length > 0) {
            return createRecipeIngredientValue({ textName: name, amountText: match[0].trim() });
        }
    }
    return createRecipeIngredientValue({ textName: text, amountText: null });
}

function buildImportSteps(
    stepLines: readonly string[],
    fallback: string,
    existingIngredients: readonly IngredientFormValues[],
): StepFormValues[] {
    const lines = stepLines.length > 0 ? stepLines : [fallback];

    return lines.map((line, index) => {
        const step = createRecipeStepValue();

        return {
            ...step,
            description: stripStepPrefix(line),
            ingredients:
                index === 0 && existingIngredients.length > 0
                    ? existingIngredients.map(ingredient => ({ ...ingredient }))
                    : step.ingredients,
        };
    });
}

function stripStepPrefix(value: string): string {
    return value.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim();
}
