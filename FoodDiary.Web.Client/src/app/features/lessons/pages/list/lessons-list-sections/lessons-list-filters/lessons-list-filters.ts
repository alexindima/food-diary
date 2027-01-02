import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective, FdUiDropdownComponent, FdUiFocusWhenDirective, FdUiIconComponent } from 'fd-ui-kit';
import { fdUiCoerceInputTextValue, FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { resolveRussianPluralCategory } from '../../../../../../shared/i18n/russian-plural.utils';
import type { LessonCategoryOption } from '../../../../lib/lesson-view.mapper';

const CATEGORY_SLOTS = 2;
const CARDS_WITHOUT_MENU = 4;

@Component({
    selector: 'fd-lessons-list-filters',
    imports: [
        FdUiCardSurfaceDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDropdownComponent,
        FdUiFocusWhenDirective,
        FdUiIconComponent,
        FdUiInputComponent,
    ],
    templateUrl: './lessons-list-filters.html',
    styleUrl: './lessons-list-filters.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonsListFiltersComponent {
    private readonly language = injectCurrentLanguage();
    public readonly categories = input.required<readonly LessonCategoryOption[]>();
    public readonly selectedCategory = input.required<string | null>();
    public readonly filterChange = output<string | null>();

    protected readonly expanded = signal(false);
    protected readonly restoreFocus = signal(false);
    protected readonly query = signal('');
    private readonly recent = linkedSignal<string | null, string[]>({
        source: this.selectedCategory,
        computation: (current, previous) => {
            const recent = previous?.value ?? [];
            return current !== null ? [current, ...recent.filter(value => value !== current)].slice(0, CATEGORY_SLOTS) : recent;
        },
    });
    protected readonly cards = computed(() => {
        const options = this.categories();
        const recent = this.recent();
        if (options.length <= CARDS_WITHOUT_MENU) {
            return options;
        }
        const chosen = options.filter(option => option.value !== null && recent.includes(option.value));
        const remaining = options.filter(option => option.value !== null && !chosen.includes(option));
        const visible = new Set([...chosen, ...remaining].slice(0, CATEGORY_SLOTS));
        return options.filter(option => option.value === null || visible.has(option));
    });
    protected readonly moreCount = computed(() => this.categories().length - this.cards().length);
    protected readonly moreKey = computed(() => {
        const count = this.moreCount();
        // The menu is shown only when at least two topics are hidden.
        const plural = this.language().startsWith('ru') ? resolveRussianPluralCategory(count) : 'many';
        return `LESSONS.MORE_CATEGORIES.${plural}`;
    });
    protected readonly matches = computed(() => {
        const query = this.query().trim().toLowerCase();
        const visible = this.cards();
        return this.categories().filter(
            option => option.value !== null && (query.length > 0 ? option.label.toLowerCase().includes(query) : !visible.includes(option)),
        );
    });

    protected search(value: FdUiInputValue): void {
        this.query.set(fdUiCoerceInputTextValue(value));
    }

    protected close(restore = true): void {
        this.expanded.set(false);
        this.query.set('');
        this.restoreFocus.set(restore);
    }

    protected closeFromKeyboard(event: Event): void {
        event.preventDefault();
        event.stopPropagation();
        this.close();
    }

    protected select(value: string | null): void {
        this.close();
        this.filterChange.emit(value);
    }
}
