import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { AiInputActionBarComponent } from '../../ai-input-bar/ai-input-action-bar';
import type { AiInputBarResult } from '../../ai-input-bar/ai-input-bar.types';
import { MealCardComponent, type MealCardItem } from '../../meal-card/meal-card';
import type { MealPreviewEntry } from '../meals-preview-lib/meals-preview.types';

let nextPanelId = 0;

@Component({
    selector: 'fd-meals-preview-entry',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, MealCardComponent, AiInputActionBarComponent],
    templateUrl: './meals-preview-entry.html',
    styleUrl: '../meals-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'closeInline($event)' },
})
export class MealsPreviewEntryComponent {
    private readonly injector = inject(Injector);
    private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

    public readonly entry = input.required<MealPreviewEntry>();
    public readonly inline = input(false);
    public readonly showAddButtons = input.required<boolean>();
    public readonly showAiButtons = input.required<boolean>();
    public readonly expandedAiSlot = input<string | null>(null);
    public readonly isAiMealSaving = input(false);
    public readonly aiMealClearToken = input(0);
    public readonly favoriteLoadingIds = input<ReadonlySet<string>>(new Set());
    public readonly favoriteToggle = output<{ id: string }>();

    public readonly open = output<MealCardItem>();
    public readonly add = output<string | null | undefined>();
    public readonly aiToggle = output<string | null | undefined>();
    public readonly aiMealCreateRequested = output<AiInputBarResult>();

    protected readonly panelId = `meal-preview-input-${nextPanelId++}`;
    protected readonly canExpand = computed(() => this.showAiButtons() && (this.entry().slot ?? null) !== null);
    protected readonly isExpanded = computed(() => this.canExpand() && this.expandedAiSlot() === this.entry().slot);
    protected readonly hasOpened = linkedSignal({
        source: this.isExpanded,
        computation: (expanded, previous): boolean => expanded || previous?.value === true,
    });

    protected activate(): void {
        if (this.isAiMealSaving()) {
            return;
        }
        if (this.canExpand()) {
            this.aiToggle.emit(this.entry().slot);
        } else {
            this.add.emit(this.entry().slot);
        }
    }

    protected closeInline(event?: Event): void {
        if (
            !this.inline() ||
            !this.isExpanded() ||
            this.isAiMealSaving() ||
            event?.defaultPrevented === true ||
            (event instanceof KeyboardEvent && event.isComposing)
        ) {
            return;
        }
        event?.stopPropagation();
        this.activate();
        afterNextRender(
            () => {
                this.trigger()?.nativeElement.focus({ preventScroll: true });
            },
            { injector: this.injector },
        );
    }
}
