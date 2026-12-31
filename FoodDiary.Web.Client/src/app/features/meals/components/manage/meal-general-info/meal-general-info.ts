import { ChangeDetectionStrategy, Component, computed, type ElementRef, input, linkedSignal, output, viewChild } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import { ImageUploadFieldComponent } from '../../../../../components/shared/image-upload-field/image-upload-field';
import type { Meal } from '../../../../../shared/models/meal.data';
import type { MealId } from '../../../../../shared/models/semantics/entity-id';
import type { MealFormValues } from '../meal-manage-lib/meal-manage.types';

export type MealGeneralFieldErrors = {
    date: string | null;
    time: string | null;
    mealType: string | null;
    comment: string | null;
};

@Component({
    selector: 'fd-meal-general-info',
    imports: [FormField, TranslatePipe, FdUiCardComponent, FdUiIconComponent, FdUiTextareaComponent, ImageUploadFieldComponent],
    templateUrl: './meal-general-info.html',
    styleUrl: './meal-general-info.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealGeneralInfoComponent {
    public readonly mealForm = input.required<FieldTree<MealFormValues>>();
    public readonly meal = input<Meal | null>(null);
    public readonly generalErrors = input.required<MealGeneralFieldErrors>();
    public readonly photoOwnerId = input<MealId | null>(null);
    public readonly photoRequired = input(false);
    private readonly panel = viewChild<ElementRef<HTMLDetailsElement>>('panel');
    public readonly photosUploading = output<boolean>();
    protected readonly expanded = linkedSignal({
        source: () => ({ meal: this.meal(), photoRequired: this.photoRequired() }),
        computation: ({ meal, photoRequired }) =>
            photoRequired ||
            [meal?.imageUrl, meal?.comment, meal?.preMealSatietyLevel, meal?.postMealSatietyLevel].some(
                value => value !== null && value !== undefined && value !== '',
            ),
    });
    protected readonly opened = computed(() => this.expanded() || this.generalErrors().comment !== null);

    // eslint-disable-next-line local/prefer-protected-template-members -- Public action invoked by the parent editor's task banner.
    public revealPhoto(): void {
        this.expanded.set(true);
        const panel = this.panel()?.nativeElement;
        panel?.querySelector('summary')?.focus({ preventScroll: true });
        panel?.scrollIntoView({ block: 'center' });
    }
}
