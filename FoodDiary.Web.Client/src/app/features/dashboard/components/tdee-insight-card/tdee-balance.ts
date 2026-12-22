import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { balanceScale, compareEnergy, FULL_SCALE } from '../../lib/tdee-tracking';

const CLOSE_MARKERS_PERCENT = 5;

@Component({
    selector: 'fd-tdee-balance',
    imports: [DecimalPipe, TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './tdee-balance.html',
    styleUrl: './tdee-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TdeeBalanceComponent {
    private readonly goalButton = viewChild<FdUiButtonComponent>('goalButton');
    protected readonly locale = injectCurrentLanguage();
    public readonly goal = input.required<number>();
    public readonly expenditure = input.required<number>();
    public readonly showGoal = output();
    public readonly setup = output();
    protected readonly scale = computed(() => balanceScale(this.goal(), this.expenditure()));
    protected readonly preview = linkedSignal({ source: this.scale, computation: (): number | null => null });
    protected readonly value = computed(() => this.preview() ?? Math.round(this.goal()));
    protected readonly comparison = computed(() => compareEnergy(this.value(), this.expenditure()));
    protected readonly position = computed(() => {
        const { min, max } = this.scale();
        return ((this.value() - min) / (max - min)) * FULL_SCALE;
    });
    protected readonly closeMarkers = computed(() => Math.abs(this.position() - this.scale().percent) < CLOSE_MARKERS_PERCENT);

    // eslint-disable-next-line local/prefer-protected-template-members -- Restores focus from the parent after leaving goal settings.
    public focusGoal(): void {
        this.goalButton()?.focus();
    }
}
