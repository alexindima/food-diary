import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
    selector: 'fd-tdee-emblem',
    templateUrl: './tdee-emblem.html',
    styleUrl: './tdee-emblem.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true' },
})
export class TdeeEmblemComponent {
    public readonly adaptive = input.required<boolean>();
}
