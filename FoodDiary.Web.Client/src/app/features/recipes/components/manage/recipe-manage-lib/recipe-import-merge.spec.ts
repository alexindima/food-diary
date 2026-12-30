import { describe, expect, it } from 'vitest';

import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { parseRecipeImportDraft } from './recipe-import-draft.mapper';
import { prepareRecipeImport } from './recipe-import-merge';
import type { IngredientFormValues, RecipeFormValues } from './recipe-manage.types';
import { createRecipeFormValue, createRecipeIngredientValue, createRecipeStepValue } from './recipe-manage-form.mapper';

function parse(text: string, sourceUrl = ''): Partial<RecipeFormValues> {
    const draft = parseRecipeImportDraft({
        text,
        existingIngredients: [],
        ingredientsLabel: 'Ingredients',
        sourceUrl,
        sourceLabel: 'URL',
    });
    if (draft === null) {
        throw new Error('Expected draft');
    }
    return draft;
}

function editor(): RecipeFormValues {
    return {
        ...createRecipeFormValue(),
        name: 'Original',
        description: 'Keep this note',
        comment: 'Private source',
        steps: [
            {
                ...createRecipeStepValue(),
                description: 'Mix',
                images: [imageSelection('https://example.test/step.png', null)],
                ingredients: [createRecipeIngredientValue({ textName: 'Water', amountText: '50 ml' })],
            },
            {
                ...createRecipeStepValue(),
                description: 'Pour',
                ingredients: [createRecipeIngredientValue({ textName: 'Milk', amountText: '100 ml' })],
            },
        ],
    };
}

function ingredients(draft: Partial<RecipeFormValues>): IngredientFormValues[] {
    return draft.steps?.flatMap(step => step.ingredients) ?? [];
}

it('imports a supplied description and retains empty editor rows for review', () => {
    const current = editor();
    current.steps.push({ ...createRecipeStepValue(), ingredients: [createRecipeIngredientValue()] });
    const preview = prepareRecipeImport(parse('Salad\nFor lunch\nSteps:\nMix'), current);
    expect(preview.draft.description).toBe('For lunch');
    expect(ingredients(preview.draft).map(item => item.foodName)).toEqual(['Water', 'Milk', null]);
});

describe('prepareRecipeImport', () => {
    it('retains the title and private notes when a list has a source but no title, even on reimport', () => {
        const current = editor();
        const source = parse('Ингредиенты:\nТворог 200 г', 'https://example.test/recipe');
        const first = prepareRecipeImport(source, current);
        const second = prepareRecipeImport(source, { ...current, ...first.draft });
        expect(second.draft).toMatchObject({
            name: current.name,
            comment: 'Private source\n\nURL: https://example.test/recipe',
        });
        expect(second.replacesSteps).toBe(false);
        expect(second.draft.steps?.[0]?.description).toBe('Mix');
    });

    it('warns before replacing instructions, preserves existing ingredients once and leaves the editor alone', () => {
        const current = editor();
        const source = parse('Cake\nIngredients:\nFlour 50 g\nSteps:\nBake\nCool');
        const preview = prepareRecipeImport(source, current);
        expect(preview.replacesSteps).toBe(true);
        expect(preview.keepsIngredients).toBe(true);
        expect(preview.draft.steps?.map(step => step.description)).toEqual(['Bake', 'Cool']);
        const second = prepareRecipeImport(source, { ...current, ...preview.draft });
        expect(ingredients(second.draft).map(item => item.textName)).toEqual(['Water', 'Milk', 'Flour']);
        expect(current).toEqual(editor());
        expect(ingredients(source)).toHaveLength(1);
    });

    it('keeps existing instructions and photos if only a list of ingredients is pasted', () => {
        const current = editor();
        const preview = prepareRecipeImport(parse('Ingredients:\nMilk 100 ml\nSalt'), current);
        expect(preview.replacesSteps).toBe(false);
        expect(preview.draft).toMatchObject({ name: current.name, description: current.description, comment: current.comment });
        expect(preview.draft.steps?.[0]?.images).toEqual(current.steps[0]?.images);
        expect(preview.draft.steps?.[1]).toEqual(current.steps[1]);
        expect(ingredients(preview.draft).map(item => item.foodName)).toEqual(['Water', 'Salt', 'Milk']);
    });

    it('keeps repeated portions and recognizes equivalent units in both languages', () => {
        const source = parse('Tea\nIngredients:\n50 мл water\n50 ml Water\nSteps:\nMix');
        const preview = prepareRecipeImport(source, editor());
        expect(ingredients(preview.draft).map(item => item.foodName)).toEqual(['Milk', 'Water', 'Water']);
    });

    it('detects an existing photo even if the instruction has not been written yet', () => {
        const current = createRecipeFormValue();
        current.steps = [{ ...createRecipeStepValue(), imageUrl: imageSelection('https://example.test/step.png', null) }];
        expect(prepareRecipeImport(parse('Soup\nSteps:\nSimmer'), current).replacesSteps).toBe(true);
    });
});
