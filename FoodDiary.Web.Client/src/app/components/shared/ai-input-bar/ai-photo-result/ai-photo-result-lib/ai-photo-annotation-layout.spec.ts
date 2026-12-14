import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import {
    canFitOutsideAiPhotoCards,
    evaluateAiPhotoAnnotationLayout,
    fitAiPhotoAnnotationLayout,
    optimizeAiPhotoAnnotationLayout,
    resolveAiPhotoAnnotationConnectorPath,
} from './ai-photo-annotation-layout';
import type { AiPhotoAnnotation } from './ai-photo-result.types';

/* eslint-disable @typescript-eslint/no-magic-numbers -- Coordinates intentionally describe geometry test fixtures. */
const SCENARIOS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
    [
        [34, 24],
        [66, 24],
        [31, 50],
        [69, 50],
        [37, 76],
        [63, 76],
    ],
    [
        [42, 42],
        [50, 38],
        [58, 43],
        [43, 56],
        [51, 62],
        [60, 55],
    ],
    [
        [16, 48],
        [30, 52],
        [43, 47],
        [57, 53],
        [70, 48],
        [84, 52],
    ],
    [
        [48, 13],
        [52, 27],
        [47, 41],
        [53, 58],
        [48, 73],
        [52, 87],
    ],
    [
        [15, 16],
        [50, 19],
        [84, 15],
        [18, 82],
        [51, 76],
        [83, 84],
    ],
];
/* eslint-enable @typescript-eslint/no-magic-numbers -- End of geometry fixture coordinates. */
const SCENARIO_CASES = SCENARIOS.map(points => [points] as const);
const FRAME_SIZE = 100;
const PORTRAIT_STAGE_LEFT = -36;
const PORTRAIT_STAGE_RIGHT = 136;
const PORTRAIT_STAGE_PADDING = 4;
const PORTRAIT_TOGGLE_RESERVED_X = 130;
const PORTRAIT_TOGGLE_RESERVED_BOTTOM = 18;
const OVERSIZED_PRODUCT_COUNT = 18;
const OVERSIZED_GRID_COLUMNS = 6;
const OVERSIZED_GRID_START = 10;
const OVERSIZED_GRID_X_STEP = 15;
const OVERSIZED_GRID_Y_STEP = 35;

function createAnnotations(points: ReadonlyArray<readonly [number, number]>): AiPhotoAnnotation[] {
    return points.map(([centerX, centerY], index) => ({
        id: `food-${index}`,
        name: `Food ${index + 1}`,
        amountLabel: '100 g',
        centerX,
        centerY,
        cardX: 0,
        cardY: 0,
        cardWidth: 0,
        cardHeight: 0,
        connectorPoints: [
            { x: centerX, y: centerY },
            { x: centerX, y: centerY },
        ],
        connectorPath: '',
        calories: 100,
        protein: 10,
        fat: 5,
        carbs: 15,
    }));
}

function createOversizedAnnotations(): AiPhotoAnnotation[] {
    return createAnnotations(
        Array.from(
            { length: OVERSIZED_PRODUCT_COUNT },
            (_, index) =>
                [
                    OVERSIZED_GRID_START + (index % OVERSIZED_GRID_COLUMNS) * OVERSIZED_GRID_X_STEP,
                    OVERSIZED_GRID_START + Math.floor(index / OVERSIZED_GRID_COLUMNS) * OVERSIZED_GRID_Y_STEP,
                ] as const,
        ),
    );
}

describe('AI photo portrait side space', () => {
    it.each([
        { name: 'a hidden image frame', frame: 0, pane: 984, fits: false },
        { name: 'a pane one pixel too narrow', frame: 600, pane: 983, fits: false },
        { name: 'a pane with exactly enough space', frame: 600, pane: 984, fits: true },
    ])('detects whether outside cards fit for $name', ({ frame, pane, fits }) => {
        expect(canFitOutsideAiPhotoCards(frame, pane)).toBe(fits);
    });
});

describe('AI photo annotation layout', () => {
    it.each(SCENARIO_CASES)('keeps cards within the image and avoids card overlaps', points => {
        const layout = optimizeAiPhotoAnnotationLayout(createAnnotations(points));
        const metrics = evaluateAiPhotoAnnotationLayout(layout);

        expect(metrics.cardOverlaps).toBe(0);
        expect(metrics.coveredProducts).toBe(0);
        for (const annotation of layout) {
            expect(annotation.cardX).toBeGreaterThanOrEqual(0);
            expect(annotation.cardY).toBeGreaterThanOrEqual(0);
            expect(annotation.cardX + annotation.cardWidth).toBeLessThanOrEqual(FRAME_SIZE);
            expect(annotation.cardY + annotation.cardHeight).toBeLessThanOrEqual(FRAME_SIZE);
        }
    });

    it.each(SCENARIO_CASES)('avoids connector crossings for representative food arrangements', points => {
        const metrics = evaluateAiPhotoAnnotationLayout(optimizeAiPhotoAnnotationLayout(createAnnotations(points)));

        expect(metrics.connectorCrossings).toBe(0);
        expect(metrics.connectorCardIntersections).toBe(0);
    });

    it('produces the same result for the same product coordinates', () => {
        const annotations = createAnnotations(requiredItem(SCENARIOS, 0));

        expect(optimizeAiPhotoAnnotationLayout(annotations)).toEqual(optimizeAiPhotoAnnotationLayout(annotations));
    });

    it('keeps foods in their original order after assigning card positions', () => {
        const edge = 12;
        const center = 50;
        const annotations = createAnnotations([
            [edge, edge],
            [center, center],
            [FRAME_SIZE - edge, edge],
        ]);

        const layout = optimizeAiPhotoAnnotationLayout(annotations);

        expect(layout.map(annotation => annotation.id)).toEqual(annotations.map(annotation => annotation.id));
        expect(evaluateAiPhotoAnnotationLayout(layout).cardOverlaps).toBe(0);
    });

    it('places portrait annotation cards outside the photo bounds with stage padding', () => {
        const layout = optimizeAiPhotoAnnotationLayout(createAnnotations(requiredItem(SCENARIOS, 0)), true);

        expect(layout.some(annotation => annotation.cardX < 0)).toBe(true);
        expect(layout.some(annotation => annotation.cardX >= FRAME_SIZE)).toBe(true);
        expect(evaluateAiPhotoAnnotationLayout(layout).cardOverlaps).toBe(0);
        for (const annotation of layout) {
            expect(annotation.cardX).toBeGreaterThanOrEqual(PORTRAIT_STAGE_LEFT + PORTRAIT_STAGE_PADDING);
            expect(annotation.cardX + annotation.cardWidth).toBeLessThanOrEqual(PORTRAIT_STAGE_RIGHT - PORTRAIT_STAGE_PADDING);
            expect(annotation.cardX < PORTRAIT_TOGGLE_RESERVED_X || annotation.cardY >= PORTRAIT_TOGGLE_RESERVED_BOTTOM).toBe(true);
        }
    });

    it('connects products to the center of the nearest card edge and allows angled lines', () => {
        const layout = optimizeAiPhotoAnnotationLayout(createAnnotations(requiredItem(SCENARIOS, 0)), true);

        expect(
            layout.some(annotation => {
                const [product, anchor] = annotation.connectorPoints;
                return product.y !== anchor.y;
            }),
        ).toBe(true);
        for (const annotation of layout) {
            const [, anchor] = annotation.connectorPoints;
            const cardCenterY = annotation.cardY + annotation.cardHeight / 2;
            const cardLeft = annotation.cardX;
            const cardRight = annotation.cardX + annotation.cardWidth;

            expect(anchor.y).toBe(cardCenterY);
            expect([cardLeft, cardRight]).toContain(anchor.x);
        }
    });

    it('returns an empty layout without search work', () => {
        expect(optimizeAiPhotoAnnotationLayout([])).toEqual([]);
    });

    it('keeps every mobile card when the full layout satisfies the safety constraints', () => {
        const annotations = createAnnotations(requiredItem(SCENARIOS, 0));

        expect(fitAiPhotoAnnotationLayout(annotations, null)).toHaveLength(annotations.length);
    });

    it('reduces an oversized mobile layout while preserving the active annotation', () => {
        const annotations = createOversizedAnnotations();
        const activeId = annotations.at(-1)?.id ?? null;
        const layout = fitAiPhotoAnnotationLayout(annotations, activeId);

        expect(layout.length).toBeGreaterThan(0);
        expect(layout.length).toBeLessThan(annotations.length);
        expect(layout.some(annotation => annotation.id === activeId)).toBe(true);
    });
});
describe('AI photo annotation search budget', () => {
    it('retains the existing geometry and order when no search states are requested', () => {
        const placed = optimizeAiPhotoAnnotationLayout(createAnnotations(requiredItem(SCENARIOS, 0)));
        const original = structuredClone(placed);

        const layout = optimizeAiPhotoAnnotationLayout(placed, false, 0);

        expect(layout).toEqual(original);
        expect(layout).not.toBe(placed);
        expect(placed).toEqual(original);
    });
});
describe('AI photo connector geometry', () => {
    /* eslint-disable @typescript-eslint/no-magic-numbers -- Planned and rendered card fixtures use percentage coordinates. */
    it.each([
        ['left', { x: 15, y: 27 }, '43,61 10,34'],
        ['right', { x: 45, y: 27 }, '43,61 50,34'],
        ['top', { x: 30, y: 20 }, '43,61 30,24'],
        ['bottom', { x: 30, y: 34 }, '43,61 30,44'],
    ] as const)('keeps the planned %s attachment when the card changes size', (_edge, plannedAnchor, expected) => {
        const annotation = requiredItem(createAnnotations([[43, 61]]), 0);
        const planned: AiPhotoAnnotation = {
            ...annotation,
            cardX: 15,
            cardY: 20,
            cardWidth: 30,
            cardHeight: 14,
            connectorPoints: [annotation.connectorPoints[0], plannedAnchor],
        };

        expect(resolveAiPhotoAnnotationConnectorPath(planned, { x: 10, y: 24, width: 40, height: 20 })).toBe(expected);
    });

    it('still detects close products when a connector starts and ends at the same point', () => {
        const annotations = createAnnotations([
            [50, 50],
            [52, 50],
            [82, 82],
        ]);

        expect(evaluateAiPhotoAnnotationLayout(annotations)).toMatchObject({ connectorLength: 0, connectorProductProximity: 2 });
    });
    /* eslint-enable @typescript-eslint/no-magic-numbers -- End of percentage geometry fixtures. */
});

describe('AI photo layout capacity', () => {
    it.each([
        ['portrait', true],
        ['landscape', false],
    ] as const)('positions every card within a crowded %s photo', (_orientation, allowCardsOutsidePhoto) => {
        const annotations = createOversizedAnnotations();
        const original = structuredClone(annotations);

        const layout = optimizeAiPhotoAnnotationLayout(annotations, allowCardsOutsidePhoto);

        expect(annotations).toEqual(original);
        expect(layout.map(({ id, name, centerX, centerY }) => ({ id, name, centerX, centerY }))).toEqual(
            original.map(({ id, name, centerX, centerY }) => ({ id, name, centerX, centerY })),
        );
        for (const card of layout) {
            expect(card.cardWidth).toBeGreaterThan(0);
            expect(card.cardHeight).toBeGreaterThan(0);
            expect(card.cardX).toBeGreaterThanOrEqual(0);
            expect(card.cardY).toBeGreaterThanOrEqual(0);
            expect(card.cardX + card.cardWidth).toBeLessThanOrEqual(FRAME_SIZE);
            expect(card.cardY + card.cardHeight).toBeLessThanOrEqual(FRAME_SIZE);
            expect(card.connectorPoints[0]).toEqual({ x: card.centerX, y: card.centerY });
        }
    });
});
