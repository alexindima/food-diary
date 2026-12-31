import type { ClientTask, DietologistRecommendation } from '../../../shared/models/dietologist.data';
import { type UtcInstant, utcInstant } from '../../../shared/models/semantics/date-value';

export const WEEK_LENGTH = 7;
const MAX_TITLE = 86;
const TITLE_CLIP = 83;
export function shiftDay(day: Date, delta: number): Date {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + delta);
}
export function weekWindow(day: Date): { start: Date; fromUtc: UtcInstant; toUtc: UtcInstant } {
    const start = shiftDay(day, -((day.getDay() + WEEK_LENGTH - 1) % WEEK_LENGTH));
    return { start, fromUtc: utcInstant(start.toISOString()), toUtc: utcInstant(shiftDay(start, WEEK_LENGTH).toISOString()) };
}
export function dueOn(task: ClientTask, day: Date): boolean {
    return task.dueAtUtc !== null && new Date(task.dueAtUtc).toDateString() === day.toDateString();
}
export function isOverdue(task: ClientTask, now: number): boolean {
    return task.status === 'Open' && task.canChangeStatus === true && task.dueAtUtc !== null && Date.parse(task.dueAtUtc) < now;
}
export function adviceTitle(item: DietologistRecommendation): string {
    const first = item.text.trim().split(/[\r\n]|(?<=[.!?])\s/u)[0] ?? '';
    return first.length > MAX_TITLE ? `${first.slice(0, TITLE_CLIP).trimEnd()}…` : first;
}
export function previewFor(item: DietologistRecommendation): string {
    return item.lastCommentText ?? item.text.trim().slice(adviceTitle(item).replace(/…$/u, '').length).trim();
}
export function doctorName(item: { dietologistFirstName?: string | null; dietologistLastName?: string | null }): string {
    return [item.dietologistFirstName, item.dietologistLastName].filter(Boolean).join(' ');
}
