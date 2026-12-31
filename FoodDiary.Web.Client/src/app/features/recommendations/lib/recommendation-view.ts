import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import type { ClientTask, DietologistRecommendation } from '../../../shared/models/dietologist.data';
import { type UtcInstant, utcInstant } from '../../../shared/models/semantics/date-value';
import { profileInputFields, profileStartOfDay } from '../../../shared/platform/profile-instant';

export const WEEK_LENGTH = 7;
const MAX_TITLE = 86;
const TITLE_CLIP = 83;
export function shiftDay(day: Date, delta: number): Date {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + delta);
}
export function calendarDate(value: string | null): Date | null {
    const day = parseLocalDateInputValue(value);
    return day !== null && formatDateInputValue(day) === value ? day : null;
}
export function weekWindow(
    day: Date,
    zone = new Intl.DateTimeFormat().resolvedOptions().timeZone,
): { start: Date; fromUtc: UtcInstant; toUtc: UtcInstant } {
    const start = shiftDay(day, -((day.getDay() + WEEK_LENGTH - 1) % WEEK_LENGTH));
    return {
        start,
        fromUtc: utcInstant(profileStartOfDay(start, zone).toISOString()),
        toUtc: utcInstant(profileStartOfDay(shiftDay(start, WEEK_LENGTH), zone).toISOString()),
    };
}
export function taskDay(task: ClientTask, zone: string): string | null {
    return task.mealDate ?? (task.dueAtUtc === null ? null : profileInputFields(new Date(task.dueAtUtc), zone).date);
}
export function dueOn(task: ClientTask, day: Date, zone = new Intl.DateTimeFormat().resolvedOptions().timeZone): boolean {
    return taskDay(task, zone) === formatDateInputValue(day);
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
