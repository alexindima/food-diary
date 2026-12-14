import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { getClientTitle } from '../../../lib/client-title';
import { formatDietologistDate } from '../../../lib/dietologist-date.utils';
import { buildClientCardViewModels, getClientInitials } from './dietologist-clients.mapper';
import { createClient, VALID_CLIENT_ACCEPTED_AT_UTC } from './dietologist-clients.test-data';

describe('dietologist clients mapper', () => {
    it('handles a Telegram-only profile without inventing an email', () => {
        const client = createClient({ firstName: null, lastName: null, email: null });
        expect(getClientTitle(client)).toBeNull();
        expect(getClientInitials(client)).toBe('?');
        expect(requiredItem(buildClientCardViewModels([client], 'ru'), 0).client.email).toBeNull();
    });

    it('builds client titles from full name or email fallback', () => {
        expect(getClientTitle(createClient({ firstName: 'Alex', lastName: 'Ivanov' }))).toBe('Alex Ivanov');
        expect(getClientTitle(createClient({ firstName: null, lastName: null, email: 'client@example.com' }))).toBe('client@example.com');
    });

    it('builds initials from profile names or email fallback', () => {
        expect(getClientInitials(createClient({ firstName: ' Alex ', lastName: ' Ivanov ' }))).toBe('AI');
        expect(getClientInitials(createClient({ firstName: null, lastName: null, email: 'client@example.com' }))).toBe('C');
    });

    it('keeps invalid dates unchanged', () => {
        expect(formatDietologistDate(utcInstant('not-a-date'), 'en')).toBe('not-a-date');
    });

    it.each([
        { language: 'en', locale: 'en-US' },
        { language: 'ru', locale: 'ru-RU' },
    ])('formats the connection date for $language on the client card', ({ language, locale }) => {
        const result = buildClientCardViewModels([createClient()], language);

        expect(result).toHaveLength(1);
        expect(requiredItem(result, 0).title).toBe('Alex Ivanov');
        expect(requiredItem(result, 0).initials).toBe('AI');
        const connected = new Date(VALID_CLIENT_ACCEPTED_AT_UTC);
        const label = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(connected);
        expect(requiredItem(result, 0).connectedDateLabel).toBe(label);
    });
});
