import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import {
    IMAGE_GALLERY_MAX_PHOTOS,
    ImageGalleryEditorComponent,
} from '../../../../../components/shared/image-gallery-editor/image-gallery-editor';
import { type ImageSelection, sameOrderedImageSelections } from '../../../../../shared/models/image-upload.data';
import type { RecipeId } from '../../../../../shared/models/semantics/entity-id';
import { injectRecipeCategoryOptions } from '../../../lib/recipe-category-options';
import type { RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';

type ErrorField = 'name' | 'cookTime' | 'prepTime' | 'servings';

@Component({
    selector: 'fd-recipe-basic-info',
    imports: [
        FormField,
        TranslatePipe,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        ImageGalleryEditorComponent,
    ],
    templateUrl: './recipe-basic-info.html',
    styleUrl: './recipe-basic-info.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeBasicInfoComponent {
    private readonly translateService = inject(TranslateService);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    private readonly languageChange = toSignal(this.translateService.onLangChange);

    public readonly form = input.required<FieldTree<RecipeFormValues>>();
    public readonly photoOwnerId = input<RecipeId | null>(null);
    public readonly photosUploading = output<boolean>();
    protected readonly photoLimit = IMAGE_GALLERY_MAX_PHOTOS;
    protected readonly categoryOptions = injectRecipeCategoryOptions();
    protected readonly photos = computed(() => {
        const value = this.form()().value();
        const cover = value.imageUrl;
        return value.images ?? (cover !== null && (cover.kind === 'legacy-asset-only' || (cover.url?.length ?? 0) > 0) ? [cover] : []);
    });
    protected readonly fieldErrors = computed(() => {
        this.languageChange();

        return {
            name: this.getControlError('name'),
            cookTime: this.getControlError('cookTime'),
            prepTime: this.getControlError('prepTime'),
            servings: this.getControlError('servings'),
        };
    });

    protected setPhotos(images: ImageSelection[]): void {
        const changed = !sameOrderedImageSelections(this.photos(), images);
        this.form()().value.update(value => ({ ...value, images, imageUrl: images[0] ?? null }));
        if (changed) {
            this.form()().markAsDirty();
        }
    }
    protected setCover(image: ImageSelection | null): void {
        if (image !== null) {
            this.setPhotos([image, ...this.photos().filter(item => item !== image)]);
        }
    }

    private getControlError(controlName: ErrorField): string | null {
        const field = this.form()[controlName]();
        if (field.getError('required') === undefined && field.getError('integer') !== undefined && (field.touched() || field.dirty())) {
            return this.translateService.instant(
                controlName === 'servings' ? 'RECIPE_MANAGE.SERVINGS_INTEGER_ERROR' : 'FORM_ERRORS.INVALID_NUMBER',
            );
        }
        return resolveSignalFormFieldError(this.form()[controlName], this.validationErrors, this.translateService);
    }
}
