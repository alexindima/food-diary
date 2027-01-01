import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiEmptyStateComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { TdeeEmblemComponent } from './tdee-emblem';

@Component({
    selector: 'fd-tdee-setup',
    imports: [FdUiButtonComponent, FdUiEmptyStateComponent, FdUiIconComponent, SkeletonComponent, TdeeEmblemComponent, TranslatePipe],
    templateUrl: './tdee-setup.html',
    styleUrl: './tdee-setup.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TdeeSetupComponent {
    public readonly loading = input.required<boolean>();
    public readonly profileAction = output();
}
