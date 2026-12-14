import { moveItemInArray } from '@angular/cdk/drag-drop';
import { signal } from '@angular/core';

import type { FoodNutritionResponse, FoodVisionItem } from '../models/ai.data';
import { recalculateEditedAiNutrition } from './ai-nutrition-edit.utils';
import {
    type AiEditableFoodItem,
    aiEditableItemError,
    type AiEditableItemUpdateField,
    buildAiEditableItems,
    createEmptyAiEditableItem,
    normalizeAiEditableItems,
    requiresAiNutritionRecalculation,
    updateAiEditableItem,
} from './ai-photo-edit.utils';
import { createClientId } from './client-id.utils';

const LOCATION_CONFIDENCE_THRESHOLD = 0.35;

export function hasReliableLocation(
    item: FoodVisionItem,
): item is FoodVisionItem & { centerX: number; centerY: number; locationConfidence?: number | null } {
    return (
        item.centerX !== null &&
        item.centerX !== undefined &&
        item.centerY !== null &&
        item.centerY !== undefined &&
        item.centerX >= 0 &&
        item.centerX <= 1 &&
        item.centerY >= 0 &&
        item.centerY <= 1 &&
        (item.locationConfidence ?? 1) >= LOCATION_CONFIDENCE_THRESHOLD
    );
}

type PhotoEdit = {
    review: AiEditableFoodItem[];
    items: FoodVisionItem[];
    nutrition: FoodNutritionResponse | null;
};

export function createAiEditId(): string {
    return createClientId('ai-edit');
}

export class AiPhotoEditor {
    private readonly draft = signal<AiEditableFoodItem[]>([]);
    private readonly editing = signal(false);
    private readonly attempted = signal(false);
    private original: readonly AiEditableFoodItem[] = [];

    public readonly items = this.draft.asReadonly();
    public readonly isEditing = this.editing.asReadonly();
    public readonly showErrors = this.attempted.asReadonly();

    public start(results: FoodVisionItem[], nutrition: FoodNutritionResponse | null, review: AiEditableFoodItem[] = []): void {
        const items = review.length > 0 ? review : buildAiEditableItems(results, nutrition, createAiEditId);
        this.original = items;
        this.draft.set(items);
        this.attempted.set(false);
        this.editing.set(true);
    }

    public apply(nutrition: FoodNutritionResponse | null): PhotoEdit | null {
        this.attempted.set(true);
        const review = this.draft();
        if (review.some(item => aiEditableItemError(item) !== null)) {
            return null;
        }

        const active = review.filter(item => item.resolution !== 'Rejected');
        const recalculate = !requiresAiNutritionRecalculation(this.original, review);
        this.editing.set(false);
        return {
            review,
            items: normalizeAiEditableItems(active),
            nutrition: recalculate ? recalculateEditedAiNutrition(nutrition, this.original, active) : null,
        };
    }

    public cancel(): void {
        this.editing.set(false);
        this.draft.set([]);
        this.original = [];
        this.attempted.set(false);
    }

    public move({ previousIndex, currentIndex }: { previousIndex: number; currentIndex: number }): void {
        if (previousIndex === currentIndex) {
            return;
        }
        const items = [...this.draft()];
        moveItemInArray(items, previousIndex, currentIndex);
        this.draft.set(items);
    }

    public update({ index, field, value }: { index: number; field: AiEditableItemUpdateField; value: string }): void {
        this.draft.update(items => updateAiEditableItem(items, index, field, value));
    }

    public remove(index: number): void {
        this.draft.update(items => items.filter((_, itemIndex) => itemIndex !== index));
    }

    public add(): void {
        this.draft.update(items => [...items, createEmptyAiEditableItem(createAiEditId, 'g')]);
    }
}
