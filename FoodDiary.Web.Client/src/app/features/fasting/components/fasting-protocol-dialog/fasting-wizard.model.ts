import type { FastingMode } from '../../../../shared/models/fasting.data';

export const MODE_LABELS: Record<FastingMode, string> = {
    intermittent: 'FASTING.WIZARD.DAILY',
    extended: 'FASTING.WIZARD.ONCE',
    cyclic: 'FASTING.WIZARD.CYCLE',
};

export function dayUnit(days: number, language: string): string {
    return `FASTING.DAY_UNIT_${new Intl.PluralRules(language).select(days).toUpperCase()}`;
}
