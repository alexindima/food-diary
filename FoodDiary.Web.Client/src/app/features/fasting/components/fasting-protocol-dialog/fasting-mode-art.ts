import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { FastingMode } from '../../../../shared/models/fasting.data';

@Component({
    selector: 'fd-fasting-mode-art',
    templateUrl: './fasting-mode-art.html',
    styleUrl: './fasting-mode-art.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingModeArtComponent {
    public readonly mode = input.required<FastingMode>();
}
