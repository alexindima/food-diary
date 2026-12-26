export type MeasurementChangeTone = 'positive' | 'negative' | 'neutral';

export function getMeasurementChangeTone(change: number | null, current: number | null, target: number | null): MeasurementChangeTone {
    if (change === null || change === 0 || current === null || target === null || current === target) {
        return 'neutral';
    }

    return Math.sign(change) === Math.sign(target - current) ? 'positive' : 'negative';
}

export function getMeasurementRemainingToGoal(start: number, current: number, target: number): number {
    const direction = Math.sign(target - start);
    return direction === 0 ? Math.abs(target - current) : Math.max(0, (target - current) * direction);
}
