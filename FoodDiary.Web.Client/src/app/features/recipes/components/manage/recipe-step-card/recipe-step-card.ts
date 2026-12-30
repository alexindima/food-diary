import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiFocusWhenDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { fdUiCoerceInputTextValue, FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import {
    IMAGE_GALLERY_MAX_PHOTOS,
    ImageGalleryEditorComponent,
} from '../../../../../components/shared/image-gallery-editor/image-gallery-editor';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { IngredientFormValues, StepFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { RECIPE_STEP_DESCRIPTION_MAX_LENGTH, RECIPE_STEP_TITLE_MAX_LENGTH } from '../recipe-manage-lib/recipe-manage-form.mapper';

export type RecipeStepCardField<T> = {
    error: string | null;
    value: T;
};

export type RecipeStepFieldBlur = { field: 'description' } | { field: 'amount' | 'foodName'; ingredientIndex: number };

export type RecipeStepCardState = {
    images?: ImageSelection[];
    description: RecipeStepCardField<StepFormValues['description']>;
    imageUrl: RecipeStepCardField<StepFormValues['imageUrl']>;
    ingredients: readonly RecipeStepIngredientState[];
    title: RecipeStepCardField<StepFormValues['title']>;
};

export type RecipeStepIngredientState = {
    calories?: number | null;
    key?: object;
    textName?: string | null;
    amountText?: string | null;
    amount: RecipeStepCardField<IngredientFormValues['amount']>;
    food: IngredientFormValues['food'];
    foodName: RecipeStepCardField<IngredientFormValues['foodName']>;
    nestedRecipeId: IngredientFormValues['nestedRecipeId'];
};

@Component({
    selector: 'fd-recipe-step-card',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiFocusWhenDirective,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiTextareaComponent,
        ImageGalleryEditorComponent,
        CdkDragHandle,
    ],
    templateUrl: './recipe-step-card.html',
    styleUrl: './recipe-step-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeStepCardComponent {
    private readonly translateService = inject(TranslateService);

    protected readonly descriptionMaxLength = RECIPE_STEP_DESCRIPTION_MAX_LENGTH;
    protected readonly titleMaxLength = RECIPE_STEP_TITLE_MAX_LENGTH;
    private readonly currentLanguage = injectCurrentLanguage();

    public readonly step = input.required<RecipeStepCardState>();
    public readonly stepIndex = input.required<number>();
    public readonly isExpanded = input.required<boolean>();
    public readonly optional = input(false);
    public readonly choices = input<readonly RecipeIngredientChoice[]>([]);
    public readonly assign = output<RecipeIngredientChoice>();
    public readonly busy = input(false);
    public readonly dragDisabled = input.required<boolean>();
    public readonly canMoveDown = input(false);
    public readonly focusActions = input(false);
    public readonly focusDescription = input(false);
    public readonly focusHandled = output();

    public readonly fieldBlur = output<RecipeStepFieldBlur>();
    public readonly removeStep = output();
    public readonly moveStep = output<-1 | 1>();
    public readonly toggleExpanded = output();
    public readonly stepTitleChange = output<string | null>();
    public readonly stepPhotosChange = output<ImageSelection[]>();
    public readonly photosUploading = output<boolean>();
    protected readonly uploading = signal(false);
    protected readonly photoLimit = IMAGE_GALLERY_MAX_PHOTOS;
    protected readonly photos = computed(() => {
        const step = this.step();
        const image = step.imageUrl.value;
        return step.images ?? (image !== null && (image.kind === 'legacy-asset-only' || (image.url?.length ?? 0) > 0) ? [image] : []);
    });
    public readonly stepDescriptionChange = output<string>();
    protected readonly isStepTitleEditing = signal(false);
    protected readonly descriptionMissing = computed(() => this.step().description.value.trim().length === 0);
    protected readonly descriptionSummary = computed(() => {
        this.currentLanguage();
        const description = this.step().description.value.trim();
        if (description.length === 0) {
            return this.translateService.instant('RECIPE_MANAGE.STEP_NO_DESCRIPTION');
        }
        return description;
    });
    protected readonly titleDisplay = computed(() => {
        this.currentLanguage();
        const titleValue = this.step().title.value;
        const trimmedTitle = typeof titleValue === 'string' ? titleValue.trim() : '';
        if (trimmedTitle.length > 0) {
            return trimmedTitle;
        }
        return this.translateService.instant('RECIPE_MANAGE.STEP_TITLE', { index: this.stepIndex() + 1 });
    });
    protected readonly descriptionError = computed(() => {
        this.currentLanguage();
        return this.step().description.error;
    });
    protected readonly expandedIcon = computed(() => (this.isExpanded() ? 'expand_less' : 'edit'));
    protected readonly isFirst = computed(() => this.stepIndex() === 0);
    protected toggleStepTitleEdit(): void {
        if (this.isStepTitleEditing()) {
            this.commitStepTitle();
            this.isStepTitleEditing.set(false);
            return;
        }
        this.isStepTitleEditing.set(true);
    }

    protected onStepTitleBlur(): void {
        this.commitStepTitle();
        this.isStepTitleEditing.set(false);
    }

    protected onStepTitleInput(value: FdUiInputValue): void {
        this.stepTitleChange.emit(fdUiCoerceInputTextValue(value));
    }

    protected onPhotosChange(images: ImageSelection[]): void {
        this.stepPhotosChange.emit(images);
    }

    protected onCoverChange(image: ImageSelection | null): void {
        if (image !== null) {
            this.stepPhotosChange.emit([image, ...this.photos().filter(photo => photo !== image)]);
        }
    }

    protected onUploadingChange(uploading: boolean): void {
        this.uploading.set(uploading);
        this.photosUploading.emit(uploading);
    }

    protected onStepDescriptionInput(value: FdUiInputValue): void {
        this.stepDescriptionChange.emit(fdUiCoerceInputTextValue(value));
    }

    protected onRemoveStep(): void {
        this.removeStep.emit();
    }

    protected onMoveStep(direction: -1 | 1): void {
        if (this.busy() || this.uploading() || (direction === -1 ? this.isFirst() : !this.canMoveDown())) {
            return;
        }
        this.moveStep.emit(direction);
    }

    protected onToggleExpanded(): void {
        this.toggleExpanded.emit();
    }

    private commitStepTitle(): void {
        const titleValue = this.step().title.value;
        const trimmedTitle = typeof titleValue === 'string' ? titleValue.trim() : '';
        this.stepTitleChange.emit(trimmedTitle.length > 0 ? trimmedTitle : null);
    }
}

export type RecipeIngredientChoice = { key: object; stepIndex: number; ingredientIndex: number; label: string };
