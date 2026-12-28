import { buildFastingTimeline } from '../../../shared/lib/fasting-timeline';
import type { FastingSession } from '../../../shared/models/fasting.data';

export function shouldPrioritizeDashboardFasting(session: FastingSession | null, now: number): boolean {
    if (session?.endedAtUtc !== null) {
        return false;
    }
    const start = new Date(session.startedAtUtc).getTime();
    if (!Number.isFinite(start) || start > now) {
        return false;
    }
    return !buildFastingTimeline(session, now - start).eating;
}
