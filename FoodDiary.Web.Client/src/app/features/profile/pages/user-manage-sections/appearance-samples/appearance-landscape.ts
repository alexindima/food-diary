import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { AppThemeName } from '../../../../../theme/app-theme.config';

@Component({
    selector: 'fd-appearance-landscape',
    templateUrl: './appearance-landscape.html',
    styleUrl: './appearance-landscape.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        '[attr.data-landscape]': 'theme()',
    },
})
export class AppearanceLandscapeComponent {
    public readonly theme = input.required<AppThemeName>();
}
