import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, contentChild, input } from '@angular/core';

import { type FdUiCardAppearance, FdUiCardComponent } from '../card/fd-ui-card';
import { createImageFailureState } from '../image/image-failure-state';
import { FdUiEntityCardHeaderDirective } from './fd-ui-entity-card-header.directive';

@Component({
    selector: 'fd-ui-entity-card',
    imports: [FdUiCardComponent, NgTemplateOutlet],
    templateUrl: './fd-ui-entity-card.html',
    styleUrls: ['./fd-ui-entity-card.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiEntityCardComponent {
    public readonly title = input<string>();
    public readonly meta = input<string>();
    public readonly appearance = input<FdUiCardAppearance>('default');
    public readonly imageUrl = input<string | null>();
    public readonly fallbackImage = input('assets/images/vegetables.svg');

    public readonly headerTemplate = contentChild(FdUiEntityCardHeaderDirective);

    private readonly imageFailures = createImageFailureState(() => [this.imageUrl()]);

    protected readonly resolvedImage = computed(() => {
        const imageUrl = this.imageUrl();
        if (imageUrl === null || imageUrl === undefined || imageUrl.trim().length === 0 || this.imageFailures.unavailable().has(imageUrl)) {
            return this.fallbackImage();
        }

        return imageUrl;
    });

    protected markImageUnavailable(): void {
        this.imageFailures.markFailed(this.imageUrl());
    }
}
