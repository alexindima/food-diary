import type { AiPhotoAnnotation } from './ai-photo-result.types';

const maxRings = 4;
const directions = 8;
const half = 0.5;
const tolerance = 0.01;
const percent = 100;
const touchRadius = 21;
const distance = touchRadius * 2;
type Position = { x: number; y: number };
function nearestSlot(point: Position, placed: Position[], width: number, height: number): Position {
    const bound = (x: number, max: number): number => Math.max(touchRadius, Math.min(x, max - touchRadius));
    const initial = { x: bound(point.x, width), y: bound(point.y, height) };
    const free = ({ x, y }: Position): boolean => placed.every(other => Math.hypot(other.x - x, other.y - y) >= distance - tolerance);
    if (free(initial)) {
        return initial;
    }
    for (let ring = 1; ring <= maxRings; ring++) {
        const steps = directions * ring;
        for (let step = 0; step < steps; step++) {
            const angle = (2 * Math.PI * step) / steps;
            const candidate = {
                x: bound(initial.x + Math.cos(angle) * ring * distance, width),
                y: bound(initial.y + Math.sin(angle) * ring * distance, height),
            };
            if (free(candidate)) {
                return candidate;
            }
        }
    }
    return initial;
}

// The image and marker pane use the same centred cover crop, even after a viewport rotation.
export function placeFoodPins(
    annotations: readonly AiPhotoAnnotation[],
    aspect: number,
    { w, h }: { w: number; h: number },
): Array<AiPhotoAnnotation & Position> {
    const width = Math.max(w, h * aspect);
    const height = width / aspect;
    const placed: Position[] = [];
    return annotations.map(item => {
        if (w === 0 || h === 0) {
            return { ...item, x: item.centerX, y: item.centerY };
        }
        const p = nearestSlot(
            { x: w / 2 + (item.centerX / percent - half) * width, y: h / 2 + (item.centerY / percent - half) * height },
            placed,
            w,
            h,
        );
        placed.push(p);
        return { ...item, x: (percent * p.x) / w, y: (percent * p.y) / h };
    });
}
