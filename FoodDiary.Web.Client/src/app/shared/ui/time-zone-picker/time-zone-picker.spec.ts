import { PLATFORM_ID } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { createTimeZoneSearch, timeZoneOption } from './time-zone-options';
import { TimeZonePickerComponent } from './time-zone-picker';

const previewSize = 6;
const allPacificZones = 100;

const winter = new Date('2026-01-15T12:00:00Z');
const summer = new Date('2026-07-15T12:00:00Z');

describe('time zone options', () => {
    it('uses the current seasonal offset and preserves non-hour offsets', () => {
        expect(timeZoneOption('Europe/London', 'en', winter)?.offset).toBe('UTC+0');
        expect(timeZoneOption('Europe/London', 'en', summer)?.offset).toBe('UTC+1');
        expect(timeZoneOption('America/St_Johns', 'en', winter)?.offset).toBe('UTC-3:30');
        expect(timeZoneOption('Asia/Kathmandu', 'ru', winter)).toEqual({ id: 'Asia/Kathmandu', city: 'Катманду', offset: 'UTC+5:45' });
        expect(timeZoneOption('Invalid/Zone', 'ru', winter)).toBeNull();
        expect(timeZoneOption('+04:00', 'ru', winter)).toBeNull();
    });

    it('matches localized names, IANA identifiers, and UTC offsets independently of display language', () => {
        const find = createTimeZoneSearch(null, null, 'en', winter);
        expect(find('Москва', previewSize).rows[0]?.city).toBe('Moscow');
        expect(find('Тбилиси', previewSize).rows[0]?.id).toBe('Asia/Tbilisi');
        expect(find(' NEW YORK ', previewSize).rows[0]?.id).toBe('America/New_York');
        expect(find('america/new york', previewSize).rows[0]?.city).toBe('New York');
        expect(find('Europe/Kyiv', previewSize).rows[0]?.city).toBe('Kyiv');
        expect(find('UTC +05:45', previewSize).rows[0]?.city).toBe('Kathmandu');
        expect(find('UTC-3:30', previewSize).rows[0]?.id).toBe('America/St_Johns');
        expect(find('UTC', previewSize).rows[0]?.id).toBe('UTC');
    });

    it('keeps saved identifiers and every city accessible without supportedValuesOf', () => {
        const supportedValuesOf = vi.spyOn(Intl, 'supportedValuesOf');
        try {
            Object.defineProperty(Intl, 'supportedValuesOf', { value: undefined, configurable: true });
            const find = createTimeZoneSearch('Europe/Kyiv', 'Europe/Kiev', 'ru', winter);
            expect(find('Киев', previewSize).rows.map(row => row.id)).toEqual(['Europe/Kyiv']);
            expect(find('Екатеринбург', previewSize).rows[0]?.id).toBe('Asia/Yekaterinburg');
            expect(find('Pacific/', previewSize).more).toBe(true);
            expect(find('Pacific/', allPacificZones).rows.some(row => row.id === 'Pacific/Tongatapu')).toBe(true);
        } finally {
            supportedValuesOf.mockRestore();
        }
    });
});

function requireElement<T extends HTMLElement>(element: T | null): T {
    if (element === null) {
        throw new Error('Missing picker element');
    }
    return element;
}

function createPicker(value: string | null = null): {
    fixture: ComponentFixture<TimeZonePickerComponent>;
    host: HTMLElement;
    open: () => HTMLInputElement;
    selected: ReturnType<typeof vi.fn>;
    translate: TranslateService;
    type: (input: HTMLInputElement, query: string) => void;
} {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const translate = TestBed.inject(TranslateService);
    translate.use('ru');
    const fixture = TestBed.createComponent(TimeZonePickerComponent);
    const picker = fixture.componentInstance;
    const selected = vi.fn();
    picker.zoneSelected.subscribe(selected);
    fixture.componentRef.setInput('value', value);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const open = (): HTMLInputElement => {
        host.querySelector<HTMLButtonElement>('.zone-picker__trigger')?.click();
        fixture.detectChanges();
        return requireElement(document.querySelector<HTMLInputElement>('.zone-picker__panel input'));
    };
    const type = (input: HTMLInputElement, query: string): void => {
        input.value = query;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
    };
    return { fixture, host, open, selected, translate, type };
}

function press(element: HTMLElement, key: string): void {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('TimeZonePickerComponent', () => {
    it('updates the displayed language without changing the stored identifier or opening the full list', () => {
        const values = vi.spyOn(Intl, 'supportedValuesOf');
        try {
            const { fixture, host, selected, translate } = createPicker('Europe/Moscow');
            expect(host.textContent).toContain('Москва');
            expect(host.textContent).toContain('UTC+3');
            translate.use('en');
            fixture.detectChanges();
            expect(host.textContent).toContain('Moscow');
            expect(selected).not.toHaveBeenCalled();
            expect(values).not.toHaveBeenCalled();
        } finally {
            values.mockRestore();
        }
    });

    it('does not save the UTC fallback or a draft and discards the query on Escape and parent reset', () => {
        const { fixture, host, open, selected, type } = createPicker();
        expect(host.textContent).toContain('TIME_ZONE_DEFAULT_HINT');
        expect(host.textContent).toContain('UTC+0');
        const input = open();
        press(input, 'Enter');
        type(input, 'no such place');
        expect(document.querySelector('.zone-picker__empty')?.textContent).toContain('TIME_ZONE_NO_RESULTS');
        press(input, 'Enter');
        expect(host.querySelector('.zone-picker__trigger')?.getAttribute('aria-expanded')).toBe('true');
        type(input, 'Москва');
        press(input, 'Escape');
        fixture.detectChanges();
        expect(host.querySelector('.zone-picker__trigger')?.getAttribute('aria-expanded')).toBe('false');
        const reopened = open();
        expect(reopened.value).toBe('');
        type(reopened, 'Paris');
        fixture.componentInstance.resetSearch();
        fixture.detectChanges();
        expect(open().value).toBe('');
        expect(selected).not.toHaveBeenCalled();
    });

    it('loads more rows near the end without changing selection and resets the list on search', () => {
        const { fixture, open, selected, type } = createPicker('Europe/Moscow');
        const input = open();
        const list = requireElement(document.querySelector<HTMLElement>('.zone-picker__list'));
        const count = (): number => list.querySelectorAll('[data-zone-id]').length;
        const initial = count();
        expect(initial).toBeGreaterThan(0);
        Object.defineProperties(list, { clientHeight: { value: 200 }, scrollHeight: { value: 960 } });
        list.scrollTop = 100;
        list.dispatchEvent(new Event('scroll'));
        fixture.detectChanges();
        expect(count()).toBe(initial);
        list.scrollTop = 750;
        list.dispatchEvent(new Event('scroll'));
        fixture.detectChanges();
        expect(count()).toBeGreaterThan(initial);
        type(input, 'Тбилиси');
        expect(list.scrollTop).toBe(0);
        expect(count()).toBe(1);
        type(input, '');
        expect(count()).toBe(initial);
        expect(selected).not.toHaveBeenCalled();
    });

    it('emits only an explicit choice and supports arrow keys and Enter', () => {
        const { fixture, host, open, selected, type } = createPicker('Europe/Moscow');
        const input = open();
        type(input, 'Тбилиси');
        press(input, 'ArrowDown');
        const first = requireElement(document.querySelector<HTMLButtonElement>('[data-zone-id]'));
        expect(document.activeElement).toBe(first);
        press(first, 'ArrowUp');
        expect(document.activeElement).toBe(input);
        expect(selected).not.toHaveBeenCalled();
        press(input, 'Enter');
        fixture.detectChanges();
        expect(selected).toHaveBeenCalledExactlyOnceWith('Asia/Tbilisi');
        expect(host.querySelector('.zone-picker__trigger')?.getAttribute('aria-expanded')).toBe('false');
    });
});

describe('TimeZonePickerComponent selection', () => {
    it('chooses the device time zone only when requested and disables changes during save', () => {
        const { fixture, host, selected } = createPicker();
        const device = requireElement(host.querySelector<HTMLButtonElement>('.zone-picker__device button'));
        expect(selected).not.toHaveBeenCalled();
        device.click();
        expect(selected).toHaveBeenCalledExactlyOnceWith(new Intl.DateTimeFormat().resolvedOptions().timeZone);
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        expect(device.disabled).toBe(true);
        expect(host.querySelector<HTMLButtonElement>('.zone-picker__trigger')?.disabled).toBe(true);
    });

    it('keeps a selected city unchanged on reselection and ignores composition keys', () => {
        const { fixture, host, open, selected, type } = createPicker('Europe/Paris');
        const input = open();
        type(input, 'Paris');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
        expect(host.querySelector('.zone-picker__trigger')?.getAttribute('aria-expanded')).toBe('true');
        const city = requireElement(document.querySelector<HTMLButtonElement>('[data-zone-id="Europe/Paris"]'));
        expect(city.getAttribute('aria-pressed')).toBe('true');
        city.click();
        fixture.detectChanges();
        expect(host.querySelector('.zone-picker__trigger')?.getAttribute('aria-expanded')).toBe('false');
        expect(selected).not.toHaveBeenCalled();
    });
});

describe('Time zone input boundaries', () => {
    it('supports whole-hour queries and skips a missing timezone part', () => {
        const search = createTimeZoneSearch('Asia/Tbilisi', null, 'en', winter);
        expect(search('+4', previewSize).rows[0]?.id).toBe('Asia/Tbilisi');
        expect(search('+0400', previewSize).rows[0]?.id).toBe('Asia/Tbilisi');
        const parts = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValueOnce([]);
        try {
            expect(timeZoneOption('Europe/London', 'en', winter)).toBeNull();
        } finally {
            parts.mockRestore();
        }
    });

    it('can search without a device zone and clear a draft before the panel mounts', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateService(), { provide: PLATFORM_ID, useValue: 'server' }] });
        const fixture = TestBed.createComponent(TimeZonePickerComponent);
        const picker = fixture.componentInstance;
        expect(picker['device']()).toBeNull();
        expect(picker['matches']()).toEqual({ rows: [], more: false });
        picker['toggle']();
        picker['setQuery'](null);
        expect(picker['matches']().rows.length).toBeGreaterThan(0);
        picker['toggle']();
        expect(picker['searching']()).toBe(false);
    });

    it('leaves on Tab and ignores delayed actions after the picker becomes disabled', () => {
        const { fixture, open, selected, host } = createPicker();
        const input = open();
        press(input, 'Tab');
        fixture.detectChanges();
        expect(document.activeElement).toBe(host.querySelector('.zone-picker__trigger'));
        fixture.componentRef.setInput('disabled', true);
        const picker = fixture.componentInstance;
        picker['select']('Asia/Tbilisi');
        picker['toggle']();
        expect(picker['searching']()).toBe(false);
        expect(selected).not.toHaveBeenCalled();
    });

    it('moves between results without consuming other keys or wrapping past the end', () => {
        const { open } = createPicker();
        const input = open();
        const rows = document.querySelectorAll<HTMLButtonElement>('[data-zone-id]');
        const first = requireElement(rows.item(0));
        const second = requireElement(rows.item(1));
        press(input, 'ArrowDown');
        press(first, 'ArrowDown');
        expect(document.activeElement).toBe(second);
        press(second, 'x');
        expect(document.activeElement).toBe(second);
        press(second, 'ArrowUp');
        expect(document.activeElement).toBe(first);
        const last = requireElement(rows.item(rows.length - 1));
        last.focus();
        press(last, 'ArrowDown');
        expect(document.activeElement).toBe(last);
    });
});
it('formats the plain GMT zone identifier as a zero offset', () => {
    const parts = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValueOnce([{ type: 'timeZoneName', value: 'GMT' }]);
    try {
        expect(timeZoneOption('UTC', 'en', winter)?.offset).toBe('UTC+0');
    } finally {
        parts.mockRestore();
    }
});
