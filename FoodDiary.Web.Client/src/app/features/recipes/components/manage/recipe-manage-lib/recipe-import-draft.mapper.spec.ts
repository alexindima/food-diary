import { describe, expect, it } from 'vitest';

import { parseRecipeImportDraft } from './recipe-import-draft.mapper';
import { createRecipeIngredientValue } from './recipe-manage-form.mapper';

const labels = {
    ingredientsLabel: 'Ingredients',
    sourceLabel: 'Source',
};

it('keeps amounts within names and amounts without a food name as literal ingredients', () => {
    const draft = getDraft({ ...labels, text: 'Ingredients:\nChocolate 100 g bar\n2 tsp', sourceUrl: '', existingIngredients: [] });
    expect(draft.steps[0]?.ingredients).toMatchObject([
        { textName: 'Chocolate 100 g bar', amountText: null },
        { textName: '2 tsp', amountText: null },
    ]);
});

describe('parseRecipeImportDraft', () => {
    it('returns null when text and source URL are empty', () => {
        expect(parseRecipeImportDraft({ ...labels, text: '  ', sourceUrl: ' ', existingIngredients: [] })).toBeNull();
    });

    it('parses English sections and removes ordered-list prefixes', () => {
        const draft = getDraft({
            ...labels,
            text: 'Pancakes\nIngredients:\nFlour\nMilk\nSteps:\n1. Mix batter\n2) Cook',
            sourceUrl: 'https://example.test/recipe',
            existingIngredients: [],
        });

        expect(draft).toMatchObject({
            name: 'Pancakes',
            description: null,
            comment: 'Source: https://example.test/recipe',
        });
        expect(draft.steps[0]?.ingredients).toMatchObject([{ textName: 'Flour' }, { textName: 'Milk' }]);
        expect(draft.steps.map(step => step.description)).toEqual(['Mix batter', 'Cook']);
    });

    it('recognizes Russian headings', () => {
        const draft = getDraft({
            ...labels,
            text: 'Суп\nИнгредиенты:\nВода\nПриготовление:\n- Смешать',
            sourceUrl: '',
            existingIngredients: [],
        });

        expect(draft.description).toBeNull();
        expect(draft.steps[0]?.ingredients).toMatchObject([{ textName: 'Вода', foodName: 'Вода', amountText: null }]);
        expect(draft.steps[0]?.description).toBe('Смешать');
    });

    it('keeps the existing ingredient quantity once across imported steps', () => {
        const ingredient = { ...createRecipeIngredientValue(), foodName: 'Flour' };
        const draft = getDraft({
            ...labels,
            text: 'Pancakes\nSteps:\nMix\nCook',
            sourceUrl: '',
            existingIngredients: [ingredient],
        });

        expect(draft.steps[0]?.ingredients).toEqual([ingredient]);
        expect(draft.steps[1]?.ingredients).toEqual([]);
        expect(draft.steps[0]?.ingredients[0]).not.toBe(ingredient);
        expect(draft.steps.flatMap(step => step.ingredients)).toEqual([ingredient]);
    });

    it.each(['Directions', 'DIRECTIONS:', 'Directions :'])('recognizes %s as instructions', heading => {
        const draft = getDraft({
            ...labels,
            text: `Pancakes\nIngredients:\nFlour\n${heading}\n1. Mix batter\n2. Cook`,
            sourceUrl: '',
            existingIngredients: [],
        });

        expect(draft.description).toBeNull();
        expect(draft.steps[0]?.ingredients).toMatchObject([{ textName: 'Flour' }]);
        expect(draft.steps.map(step => step.description)).toEqual(['Mix batter', 'Cook']);
    });

    it('keeps a URL in the notes without turning it into a title or a cooking step', () => {
        const draft = getDraft({
            ...labels,
            text: '',
            sourceUrl: 'https://example.test/recipe',
            existingIngredients: [],
        });

        expect(draft.comment).toBe('Source: https://example.test/recipe');
        expect(draft.name).toBe('');
        expect(draft.steps[0]?.description).toBe('');
    });
});

describe('parseRecipeImportDraft section and ingredient parsing', () => {
    it('keeps notes separate and produces editable ingredient rows in source order', () => {
        const draft = getDraft({
            ...labels,
            text: 'Сырники\nНа завтрак\n## Состав:\n• Творог 5% — 300 г\n- 25,5г муки\n1) Яйцо 1 шт.\nВаниль по вкусу\nСпособ приготовления:\n1. Смешать',
            sourceUrl: '',
            existingIngredients: [],
        });
        expect(draft.description).toBe('На завтрак');
        expect(draft.steps[0]?.ingredients).toMatchObject([
            { textName: 'Творог 5%', amountText: '300 г' },
            { textName: 'муки', amountText: '25,5г' },
            { textName: 'Яйцо', amountText: '1 шт.' },
            { textName: 'Ваниль по вкусу', amountText: null },
        ]);
        expect(draft.steps[0]?.description).toBe('Смешать');
    });

    it('keeps a titleless ingredient list without inventing instructions', () => {
        const draft = getDraft({
            ...labels,
            text: 'Ingredients:\n1 1/2 cups milk\nFlour 110 g',
            sourceUrl: '',
            existingIngredients: [],
        });
        expect(draft.name).toBe('');
        expect(draft.steps[0]?.description).toBe('');
        expect(draft.steps[0]?.ingredients).toMatchObject([
            { textName: 'milk', amountText: '1 1/2 cups' },
            { textName: 'Flour', amountText: '110 g' },
        ]);
    });

    it('does not treat an inherited property name as a section', () => {
        const draft = getDraft({ ...labels, text: 'Soup\nSteps:\nconstructor\n__proto__', sourceUrl: '', existingIngredients: [] });
        expect(draft.steps.map(step => step.description)).toEqual(['constructor', '__proto__']);
    });
});

function getDraft(input: Parameters<typeof parseRecipeImportDraft>[0]): NonNullable<ReturnType<typeof parseRecipeImportDraft>> {
    const draft = parseRecipeImportDraft(input);
    if (draft === null) {
        throw new Error('Expected a recipe import draft.');
    }

    return draft;
}
