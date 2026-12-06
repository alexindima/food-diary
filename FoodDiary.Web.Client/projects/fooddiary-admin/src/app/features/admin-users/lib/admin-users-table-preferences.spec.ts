import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { type AdminId, adminId } from '../../../shared/models/semantics/admin-meaning';
import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import { DEFAULT_ADMIN_USERS_COLUMNS, DEFAULT_ADMIN_USERS_SORT } from '../models/admin-users-table.models';
import { AdminUsersTablePreferences } from './admin-users-table-preferences';

const FIRST = adminId<'user'>('first-admin');
const SECOND = adminId<'user'>('second-admin');
const FIRST_KEY = 'fooddiary-admin.accounts.table.v1.first-admin';
const INVALID_COLUMN = 42;
const BROWSER_VIEW = { localStorage };

const userId = signal<AdminId<'user'> | null>(FIRST);

function setup(platform = 'browser', view: Pick<Window, 'localStorage'> | null = BROWSER_VIEW): AdminUsersTablePreferences {
    TestBed.configureTestingModule({
        providers: [
            AdminUsersTablePreferences,
            { provide: AdminAuthService, useValue: { getUserId: userId } },
            { provide: PLATFORM_ID, useValue: platform },
            { provide: DOCUMENT, useValue: { defaultView: view } },
        ],
    });
    return TestBed.inject(AdminUsersTablePreferences);
}

beforeEach(() => {
    localStorage.clear();
    userId.set(FIRST);
});

describe('Admin Accounts table preferences', () => {
    it('restores each administrator’s chosen order, visibility and sorting on the same browser', () => {
        const preferences = setup();
        const columns = [
            { id: 'registered', visible: true },
            { id: 'account', visible: true },
            { id: 'username', visible: false },
        ] as const;
        preferences.saveColumns(columns);
        preferences.saveSort('last-active-desc');

        userId.set(SECOND);
        expect(preferences.columns()).toEqual(DEFAULT_ADMIN_USERS_COLUMNS);
        expect(preferences.sort()).toBe(DEFAULT_ADMIN_USERS_SORT);
        preferences.saveSort('email-asc');

        userId.set(FIRST);
        expect(preferences.columns().slice(0, columns.length)).toEqual(columns);
        expect(preferences.sort()).toBe('last-active-desc');
        userId.set(SECOND);
        expect(preferences.sort()).toBe('email-asc');
    });

    it('ignores obsolete or duplicated columns and adds columns missing from an earlier version', () => {
        localStorage.setItem(
            FIRST_KEY,
            JSON.stringify({
                sort: 'unsupported',
                columns: [
                    null,
                    INVALID_COLUMN,
                    {},
                    { id: 'roles' },
                    { id: 'roles', visible: 'false' },
                    { id: 'retired', visible: true },
                    { id: 'registered', visible: false },
                    { id: 'registered', visible: true },
                    { id: 'account', visible: false },
                ],
            }),
        );
        const preferences = setup();
        expect(preferences.sort()).toBe(DEFAULT_ADMIN_USERS_SORT);
        expect(preferences.columns()).toEqual([
            { id: 'registered', visible: false },
            { id: 'account', visible: true },
            ...DEFAULT_ADMIN_USERS_COLUMNS.filter(column => column.id !== 'account' && column.id !== 'registered'),
        ]);
    });

    it.each(['null', '42', '{', '{"columns":false}', '{"sort":"last-login-asc"}'])(
        'restores a usable table from stored value %s',
        stored => {
            localStorage.setItem(FIRST_KEY, stored);
            expect(setup().columns()).toEqual(DEFAULT_ADMIN_USERS_COLUMNS);
        },
    );
});

describe('Accounts table when preferences cannot be stored', () => {
    it('keeps edits in memory when storage is unavailable', () => {
        const preferences = setup('browser', {
            get localStorage(): Storage {
                throw new Error('Browser storage blocked');
            },
        });
        expect(preferences.sort()).toBe(DEFAULT_ADMIN_USERS_SORT);
        preferences.saveSort('registered-asc');
        expect(preferences.sort()).toBe('registered-asc');
        expect(localStorage.getItem(FIRST_KEY)).toBeNull();
    });

    it('does not save preferences without an administrator identity', () => {
        userId.set(null);
        const preferences = setup();
        preferences.saveSort('email-desc');
        expect(preferences.sort()).toBe('email-desc');
        expect(localStorage.length).toBe(0);
    });

    it.each(['server', 'browser'])('works in %s without a browser window', platform => {
        const preferences = setup(platform, null);
        expect(preferences.sort()).toBe(DEFAULT_ADMIN_USERS_SORT);
        preferences.saveSort('last-login-asc');
        expect(preferences.sort()).toBe('last-login-asc');
        expect(localStorage.length).toBe(0);
    });
});
