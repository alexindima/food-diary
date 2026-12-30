import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';

import { DIETOLOGIST_INVITATION_PRESETS, type DietologistPermissions } from '../../../../../shared/models/dietologist.data';

const labels = {
    PROFILE: 'shareProfile',
    MEALS: 'shareMeals',
    STATISTICS: 'shareStatistics',
    WEIGHT: 'shareWeight',
    WAIST: 'shareWaist',
    GOALS: 'shareGoals',
    HYDRATION: 'shareHydration',
    FASTING: 'shareFasting',
} as const satisfies Record<string, keyof DietologistPermissions>;

@Component({
    selector: 'fd-access-example',
    imports: [TranslatePipe, FdUiCheckboxComponent, FdUiButtonComponent],
    templateUrl: './access-example.html',
    styleUrl: './access-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccessExampleComponent {
    protected readonly presets = DIETOLOGIST_INVITATION_PRESETS;
    protected readonly selection = signal<DietologistPermissions>(this.presets.all);
    protected readonly sections = computed(() =>
        Object.entries(labels).map(([key, field]) => ({ key, field, shared: this.selection()[field] })),
    );
    protected readonly count = computed(() => this.sections().filter(item => item.shared).length);
    protected change(field: keyof DietologistPermissions, shared: boolean): void {
        this.selection.update(current => ({ ...current, [field]: shared }));
    }
}
