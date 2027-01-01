import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { placeFoodPins } from '../ai-photo-result-lib/ai-photo-annotation-layout';
import type { AiPhotoAnnotation } from '../ai-photo-result-lib/ai-photo-result.types';

@Component({
    selector: 'fd-ai-photo-annotations',
    imports: [TranslatePipe],
    templateUrl: './ai-photo-annotations.html',
    styleUrl: '../ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display:contents' },
})
export class AiPhotoAnnotationsComponent {
    public readonly imageAspectRatio = input.required<number>();
    public readonly annotations = input.required<readonly AiPhotoAnnotation[]>();
    public readonly activeAnnotationId = input.required<string | null>();
    public readonly annotationSelected = output<string>();
    private readonly pane = viewChild.required<ElementRef<HTMLElement>>('pane');
    private readonly size = signal({ w: 0, h: 0 });
    protected readonly pins = computed(() => placeFoodPins(this.annotations(), this.imageAspectRatio(), this.size()));
    protected readonly current = computed(() => this.annotations().find(a => a.id === this.activeAnnotationId()) ?? this.annotations()[0]);

    public constructor() {
        afterRenderEffect(cleanup => {
            const node = this.pane().nativeElement;
            const measure = (): void => {
                this.size.set({ w: node.clientWidth, h: node.clientHeight });
            };
            measure();
            if (typeof ResizeObserver === 'undefined') {
                return;
            }
            const observer = new ResizeObserver(measure);
            observer.observe(node);
            cleanup(() => {
                observer.disconnect();
            });
        });
    }
}
