import { describe, expect, it } from 'vitest';

import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { SHOPPING_LIST_NAME_LIMIT } from './shopping-list-input.constants';
import { repeatedListName } from './shopping-list-repeat';

describe('repeatedListName', () => {
    it('increments a copy number and skips other loaded lists without stacking suffixes', () => {
        const existing = {
            id: entityId<'shopping-list'>('copy'),
            name: 'На дачу (3)',
            itemsCount: 1,
            createdAt: utcInstant('2026-01-01T00:00:00Z'),
        };
        expect(repeatedListName('На дачу (2)', [existing])).toBe('На дачу (4)');
        expect(repeatedListName('Пикник (суббота)', [])).toBe('Пикник (суббота) (2)');
    });

    it('reserves space for the suffix without splitting a surrogate pair', () => {
        const prefix = 'я'.repeat(SHOPPING_LIST_NAME_LIMIT - ' (2)'.length - 1);
        expect(repeatedListName(`${prefix}🍏🍐`, [])).toBe(`${prefix} (2)`);
    });
});
