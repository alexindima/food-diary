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
    viewChildren,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import {
    canFitOutsideAiPhotoCards,
    evaluateAiPhotoAnnotationLayout,
    fitAiPhotoAnnotationLayout,
    resolveAiPhotoAnnotationConnectorPath,
} from '../ai-photo-result-lib/ai-photo-annotation-layout';
import type { AiPhotoAnnotation } from '../ai-photo-result-lib/ai-photo-result.types';

const FRAME_PERCENT = 100;

@Component({
    selector: 'fd-ai-photo-annotations',
    imports: [TranslatePipe],
    templateUrl: './ai-photo-annotations.html',
    styleUrl: '../ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class AiPhotoAnnotationsComponent {
    private readonly expandedAnnotationLimit = 6;
    private readonly annotationPane = viewChild.required<ElementRef<HTMLElement>>('annotationPane');
    private readonly annotationFrame = viewChild<ElementRef<HTMLElement>>('annotationFrame');
    private readonly desktopCards = viewChildren<ElementRef<HTMLButtonElement>>('desktopCard');
    private readonly mobileCards = viewChildren<ElementRef<HTMLButtonElement>>('mobileCard');

    public readonly imageAspectRatio = input.required<number>();
    public readonly annotations = input.required<readonly AiPhotoAnnotation[]>();
    public readonly mobileAnnotations = input.required<readonly AiPhotoAnnotation[]>();
    public readonly activeAnnotationId = input.required<string | null>();
    public readonly annotationSelected = output<string>();
    public readonly outsideCardSpaceChanged = output<boolean>();
    private readonly desktopConnectorPaths = signal<ReadonlyMap<string, string>>(new Map());
    private readonly mobileConnectorPaths = signal<ReadonlyMap<string, string>>(new Map());

    protected readonly cardAnnotations = computed(() => {
        const annotations = this.annotations();
        if (annotations.length <= this.expandedAnnotationLimit) {
            return evaluateAiPhotoAnnotationLayout(annotations).cardOverlaps === 0
                ? annotations
                : fitAiPhotoAnnotationLayout(annotations, this.activeAnnotationId());
        }

        const activeId = this.activeAnnotationId();
        const active = annotations.find(annotation => annotation.id === activeId);
        return active === undefined ? annotations.slice(0, 1) : [active];
    });
    protected readonly connectors = computed(() => [
        ...buildConnectors(this.cardAnnotations(), this.desktopConnectorPaths(), 'desktop'),
        ...buildConnectors(this.mobileAnnotations(), this.mobileConnectorPaths(), 'mobile'),
    ]);
    protected readonly markers = computed(() => [
        ...buildMarkers(this.annotations(), this.cardAnnotations(), 'desktop'),
        ...buildMarkers(this.annotations(), this.mobileAnnotations(), 'mobile'),
    ]);

    public constructor() {
        afterRenderEffect(onCleanup => {
            // A newly decoded image can resize the frame even without a ResizeObserver.
            this.imageAspectRatio();
            const frame = this.annotationFrame()?.nativeElement;
            const desktopCards = this.desktopCards().map(card => card.nativeElement);
            const mobileCards = this.mobileCards().map(card => card.nativeElement);
            const desktopAnnotations = this.cardAnnotations();
            const mobileAnnotations = this.mobileAnnotations();
            if (frame === undefined) {
                return;
            }
            const pane = this.annotationPane().nativeElement;
            const update = (): void => {
                const bounds = frame.getBoundingClientRect();
                this.outsideCardSpaceChanged.emit(canFitOutsideAiPhotoCards(bounds.width, pane.getBoundingClientRect().width));
                this.desktopConnectorPaths.set(this.measureConnectorPaths(bounds, desktopCards, desktopAnnotations));
                this.mobileConnectorPaths.set(this.measureConnectorPaths(bounds, mobileCards, mobileAnnotations));
            };
            update();
            const Observer = frame.ownerDocument.defaultView?.ResizeObserver;
            if (Observer !== undefined) {
                const observer = new Observer(update);
                for (const element of [pane, frame, ...desktopCards, ...mobileCards]) {
                    observer.observe(element);
                }
                onCleanup(() => {
                    observer.disconnect();
                });
            }
        });
    }

    private measureConnectorPaths(
        bounds: DOMRectReadOnly,
        cards: readonly HTMLButtonElement[],
        annotations: readonly AiPhotoAnnotation[],
    ): ReadonlyMap<string, string> {
        const paths = new Map<string, string>();
        if (bounds.width === 0 || bounds.height === 0) {
            return paths;
        }
        for (const [index, card] of cards.entries()) {
            const annotation = annotations.at(index);
            const rect = card.getBoundingClientRect();
            if (annotation === undefined || rect.width === 0 || rect.height === 0) {
                continue;
            }
            paths.set(
                annotation.id,
                resolveAiPhotoAnnotationConnectorPath(annotation, {
                    x: ((rect.left - bounds.left) / bounds.width) * FRAME_PERCENT,
                    y: ((rect.top - bounds.top) / bounds.height) * FRAME_PERCENT,
                    width: (rect.width / bounds.width) * FRAME_PERCENT,
                    height: (rect.height / bounds.height) * FRAME_PERCENT,
                }),
            );
        }
        return paths;
    }
}

type AnnotationLayout = 'desktop' | 'mobile';
type LayoutAnnotation = { annotation: AiPhotoAnnotation; key: string; layout: AnnotationLayout };

function buildConnectors(
    cards: readonly AiPhotoAnnotation[],
    paths: ReadonlyMap<string, string>,
    layout: AnnotationLayout,
): Array<LayoutAnnotation & { path: string }> {
    return cards.map(annotation => ({
        annotation,
        key: `${layout}-${annotation.id}`,
        layout,
        path: paths.get(annotation.id) ?? annotation.connectorPath,
    }));
}

function buildMarkers(
    annotations: readonly AiPhotoAnnotation[],
    cards: readonly AiPhotoAnnotation[],
    layout: AnnotationLayout,
): Array<LayoutAnnotation & { number: number }> {
    const cardIds = new Set(cards.map(annotation => annotation.id));
    return annotations
        .map((annotation, index) => ({
            annotation,
            number: index + 1,
            key: `${layout}-${annotation.id}`,
            layout,
        }))
        .filter(item => !cardIds.has(item.annotation.id));
}
