import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { HydrationCardComponent } from './hydration-card';
import { HYDRATION_CARD_ADD_AMOUNTS_ML, HYDRATION_CARD_FEEDBACK_MS, HYDRATION_MAX_AMOUNT_ML } from './hydration-card.config';
import { HydrationPortionComponent } from './hydration-portion/hydration-portion';

const TOTAL_ML = 1500;
const GOAL_ML = 2000;
const OVER_GOAL_TOTAL_ML = 3000;
const ABOVE_PROGRESS_DISPLAY_LIMIT_ML = 5000;
const VALID_ADD_AMOUNT_ML = 250;
const FRACTIONAL_AMOUNT_ML = 1.2;

describe('HydrationCardComponent saved feedback', () => {
    afterEach(() => vi.useRealTimers());

    it('confirms a saved entry and clears the animation after a short delay', async () => {
        const { fixture } = await setupComponentAsync();
        fixture.detectChanges();
        vi.useFakeTimers();
        const host = fixture.nativeElement as HTMLElement;
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.hydration-card__quick-action button'), 0).click();
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(host.querySelector('.hydration-card__added-volume')).toBeNull();

        confirmEntry(fixture, 'first');
        expect(host.querySelector('.hydration-card__added-volume')?.textContent).toContain('+250');
        expect(host.querySelector('.hydration-card__quick-action--confirmed')).not.toBeNull();
        expect(host.querySelector('.hydration-card__undo-row')).toBeNull();

        vi.advanceTimersByTime(HYDRATION_CARD_FEEDBACK_MS);
        fixture.detectChanges();
        expect(host.querySelector('.hydration-card__added-volume')).toBeNull();
        expect(host.querySelector('.hydration-card__quick-action--confirmed')).toBeNull();
    });

    it('animates consecutive equal portions independently and never treats undo as another addition', async () => {
        const { component, fixture } = await setupComponentAsync();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        for (const id of ['first', 'second']) {
            component['onAdd'](VALID_ADD_AMOUNT_ML);
            fixture.componentRef.setInput('isLoading', true);
            fixture.detectChanges();
            expect(host.querySelector('.hydration-card__added-volume')).toBeNull();
            confirmEntry(fixture, id);
            expect(host.querySelector('.hydration-card__added-volume')).not.toBeNull();
        }
        fixture.componentRef.setInput('undoEntryId', 'first');
        fixture.detectChanges();
        expect(host.querySelector('.hydration-card__added-volume')).toBeNull();
    });

    it('does not show a successful animation after a failed addition', async () => {
        const { component, fixture } = await setupComponentAsync();
        confirmEntry(fixture, 'previous');
        component['onAdd'](VALID_ADD_AMOUNT_ML);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.hydration-card__added-volume')).toBeNull();
    });
});

describe('HydrationCardComponent water motion', () => {
    const pouring = '.hydration-card--pouring';
    const celebrating = '.hydration-card__check--celebrating';

    it('starts at the saved level and celebrates only the portion crossing the target', async () => {
        const { fixture } = await setupComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        const add = getButton(host, '.hydration-card__quick-action');
        const save = (total: number): void => {
            add.click();
            fixture.componentRef.setInput('isLoading', true);
            fixture.detectChanges();
            expect(host.querySelector(pouring)).toBeNull();
            fixture.componentRef.setInput('total', total);
            confirmEntry(fixture, String(total));
        };

        add.focus();
        fixture.detectChanges();
        expect(host.querySelector(pouring)).toBeNull();
        save(TOTAL_ML + VALID_ADD_AMOUNT_ML);
        const water = requiredItem(host.querySelectorAll<HTMLElement>('.hydration-card__water'), 0);
        expect(water.style.getPropertyValue('--hydration-from')).toBe('75%');
        expect(host.querySelector(pouring)).toBeInstanceOf(HTMLElement);
        expect(host.querySelector(celebrating)).toBeNull();
        save(GOAL_ML);
        expect(water.style.getPropertyValue('--hydration-from')).toBe('87.5%');
        expect(host.querySelector(celebrating)).toBeInstanceOf(HTMLElement);
        getButton(host, '.hydration-card__history').click();
        fixture.detectChanges();
        getButton(host, '.hydration-history__nav').click();
        fixture.detectChanges();
        expect(host.querySelector(celebrating)).toBeNull();

        getButton(host, '.hydration-card__quick-action').click();
        fixture.componentRef.setInput('total', GOAL_ML + VALID_ADD_AMOUNT_ML);
        confirmEntry(fixture, 'extra');
        expect(host.querySelector('.hydration-card--goal-reached')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector(pouring)).toBeNull();
    });

    it('does not animate an unchanged snapshot or a changed goal', async () => {
        const { fixture } = await setupComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        getButton(host, '.hydration-card__quick-action').click();
        confirmEntry(fixture, 'unchanged');
        expect(host.querySelector(pouring)).toBeNull();
        getButton(host, '.hydration-card__quick-action').click();
        fixture.componentRef.setInput('total', TOTAL_ML + VALID_ADD_AMOUNT_ML);
        fixture.componentRef.setInput('goal', TOTAL_ML + VALID_ADD_AMOUNT_ML);
        confirmEntry(fixture, 'edited');
        expect(host.querySelector(pouring)).toBeNull();
    });
});

describe('HydrationCardComponent context changes and details', () => {
    it('does not flash an addition on a historical day selected while the request was saving', async () => {
        const { component, fixture } = await setupComponentAsync();
        fixture.detectChanges();
        component['onAdd'](VALID_ADD_AMOUNT_ML);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        fixture.componentRef.setInput('canAdd', false);
        confirmEntry(fixture, 'historical-entry');
        expect((fixture.nativeElement as HTMLElement).querySelector('.hydration-card__added-volume')).toBeNull();
    });

    it('opens history from the glass, restores focus on escape, and forwards goal changes', async () => {
        const { component, fixture } = await setupComponentAsync();
        const goal = vi.fn();
        component.goalAction.subscribe(goal);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const glass = getButton(host, '.hydration-card__details');
        expect(glass.getAttribute('aria-label')).toBe('HYDRATION_CARD.OPEN_DETAILS');
        glass.click();
        fixture.detectChanges();
        expect(host.querySelector('fd-hydration-history')).toBeInstanceOf(HTMLElement);
        getButton(host, '.hydration-history__nav').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(host.querySelector('fd-hydration-history')).toBeNull();
        expect(document.activeElement).toBe(getButton(host, '.hydration-card__details'));
        getButton(host, '.hydration-card__history').click();
        fixture.detectChanges();
        getButton(host, '.hydration-history__goal').click();
        expect(goal).toHaveBeenCalledOnce();
    });
});

it('returns focus to the card when loading replaces the history trigger during dismissal', async () => {
    const { fixture } = await setupComponentAsync();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    getButton(host, '.hydration-card__history').click();
    fixture.detectChanges();
    getButton(host, '.hydration-history__nav').click();
    fixture.componentRef.setInput('isLoading', true);
    fixture.detectChanges();
    expect(host.querySelector('fd-hydration-history')).toBeNull();
    expect(host.ownerDocument.activeElement).toBe(host.querySelector('.hydration-card'));
});

function confirmEntry(fixture: ComponentFixture<HydrationCardComponent>, id: string): void {
    fixture.componentRef.setInput('undoEntryId', id);
    fixture.componentRef.setInput('isLoading', false);
    fixture.detectChanges();
}

describe('HydrationCardComponent compact layout', () => {
    it('keeps saved feedback out of the card layout', async () => {
        const { fixture } = await setupComponentAsync();
        confirmEntry(fixture, 'saved-water');
        expect((fixture.nativeElement as HTMLElement).querySelector('.hydration-card__undo-row')).toBeNull();
    });

    it('does not reserve an empty confirmation row before adding water', async () => {
        const { fixture } = await setupComponentAsync();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('.hydration-card__undo-row')).toBeNull();
    });
});

describe('HydrationCardComponent amount and progress', () => {
    it('disables all additions while saving', async () => {
        const { component, fixture } = await setupComponentAsync({ isLoading: true });
        const add = vi.fn();
        component.addClick.subscribe(add);
        fixture.detectChanges();
        const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.hydration-card__quick-action button');
        expect(buttons).toHaveLength(2);
        buttons.forEach(button => {
            expect(button.disabled).toBe(true);
            button.click();
        });
        expect(add).not.toHaveBeenCalled();
    });

    it('removes quick actions on historical days while retaining the recorded amount', async () => {
        const { fixture } = await setupComponentAsync({ canAdd: false });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.hydration-card__quick-add')).toBeNull();
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(String(TOTAL_ML));
    });

    it.each([null, 0])('offers goal setup instead of an invalid progress bar for goal %s', async goal => {
        const { component, fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('goal', goal);
        fixture.detectChanges();
        const action = vi.fn();
        component.goalAction.subscribe(action);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="progressbar"]')).toBeNull();
        expect(host.querySelector('.hydration-card__vessel')).not.toBeNull();
        expect(host.querySelector('.hydration-card__water')).toBeNull();
        expect(host.querySelector('.hydration-card__total')?.textContent.replaceAll(/\D/gu, '')).toBe(String(TOTAL_ML));
        getButton(host, '.hydration-card__set-goal').click();
        expect(action).toHaveBeenCalledOnce();
    });

    it('keeps accessible progress within its maximum after exceeding the goal', async () => {
        const { fixture } = await setupComponentAsync({ total: OVER_GOAL_TOTAL_ML });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(String(GOAL_ML));
        expect(host.textContent).toContain('HYDRATION_CARD.GOAL_REACHED');
    });
    it('previews the next level without changing the saved amount, and emits once on click', async () => {
        const { component, fixture } = await setupComponentAsync();
        const add = vi.fn();
        component.addClick.subscribe(add);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const quick = getButton(host, '.hydration-card__quick-action');
        quick.focus();
        fixture.detectChanges();
        expect(host.querySelector<HTMLElement>('.hydration-card__future--visible')?.style.height).toBe('87.5%');
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(String(TOTAL_ML));
        expect(add).not.toHaveBeenCalled();
        quick.click();
        quick.click();
        expect(add).toHaveBeenCalledExactlyOnceWith(VALID_ADD_AMOUNT_ML);
    });

    it('does not emit when adding is unavailable or the amount is unsupported', async () => {
        const { component, fixture } = await setupComponentAsync({ canAdd: false });
        const addSpy = vi.fn();
        component['addClick'].subscribe(addSpy);

        component['onAdd'](VALID_ADD_AMOUNT_ML);
        expect(addSpy).not.toHaveBeenCalled();

        fixture.componentRef.setInput('canAdd', true);
        fixture.detectChanges();
        for (const invalid of [0, -1, FRACTIONAL_AMOUNT_ML, Number.NaN, HYDRATION_MAX_AMOUNT_ML + 1]) {
            component['onAdd'](invalid);
        }

        expect(addSpy).not.toHaveBeenCalled();
    });
});

describe('Rendered hydration progress', () => {
    it('keeps the recorded amount and rebuilds the progress view when a goal is cleared and restored', async () => {
        const { fixture } = await setupComponentAsync({ total: TOTAL_ML, goal: GOAL_ML });
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();

        expect(host.querySelector<HTMLElement>('.hydration-card__water')?.style.getPropertyValue('--hydration-level')).toBe('75%');

        fixture.componentRef.setInput('total', ABOVE_PROGRESS_DISPLAY_LIMIT_ML);
        fixture.detectChanges();

        expect(host.querySelector<HTMLElement>('.hydration-card__water')?.style.getPropertyValue('--hydration-level')).toBe('100%');
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(String(GOAL_ML));
        expect(host.querySelector('.hydration-card--goal-reached')).not.toBeNull();

        fixture.componentRef.setInput('goal', null);
        fixture.detectChanges();
        expect(host.querySelector('.hydration-card__total')?.textContent.trim()).toBe('5,000');
        expect(host.querySelector('.hydration-card__history')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('[role="progressbar"]')).toBeNull();
        expect(host.querySelector('.hydration-card--goal-reached')).toBeNull();

        fixture.componentRef.setInput('goal', GOAL_ML);
        fixture.detectChanges();
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuemax')).toBe(String(GOAL_ML));
        expect(host.querySelector('.hydration-card--goal-reached')).not.toBeNull();
    });
});

async function setupComponentAsync(
    overrides: Partial<{
        total: number;
        goal: number | null;
        isLoading: boolean;
        canAdd: boolean;
    }> = {},
): Promise<{
    component: HydrationCardComponent;
    fixture: ComponentFixture<HydrationCardComponent>;
    storage: {
        getJson: ReturnType<typeof vi.fn>;
        setJson: ReturnType<typeof vi.fn>;
    };
}> {
    const prefs = new Map<string, unknown>();
    const storage = {
        getJson: vi.fn((_scope: string, key: string) => prefs.get(key) ?? null),
        setJson: vi.fn((_scope: string, key: string, amount: number) => prefs.set(key, amount)),
    };
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [HydrationCardComponent],
            providers: [
                provideTranslateTesting(),
                {
                    provide: BrowserStorageService,
                    useValue: storage,
                },
            ],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(HydrationCardComponent);
    fixture.componentRef.setInput('total', overrides.total ?? TOTAL_ML);
    fixture.componentRef.setInput('goal', overrides.goal ?? GOAL_ML);
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('canAdd', overrides.canAdd ?? true);

    return {
        component: fixture.componentInstance,
        fixture,
        storage,
    };
}

function getButton(host: HTMLElement, selector: string): HTMLButtonElement {
    const button = host.querySelector(`${selector} button`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing button ${selector}`);
    }
    return button;
}

function fillAmount(fixture: ComponentFixture<HydrationCardComponent>, text: string): HTMLInputElement {
    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector('.hydration-portion__amount input');
    if (!(input instanceof HTMLInputElement)) {
        throw new Error('Missing portion editor');
    }
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    return input;
}

describe('Hydration card custom portion', () => {
    const alice = entityId<'user'>('alice');
    const bob = entityId<'user'>('bob');
    const portion = 325;
    const openEditorAsync = async (): Promise<Awaited<ReturnType<typeof setupComponentAsync>> & { host: HTMLElement }> => {
        const result = await setupComponentAsync();
        const { fixture } = result;
        fixture.componentRef.setInput('ownerId', alice);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        getButton(host, '.hydration-card__custom-action').click();
        fixture.detectChanges();
        return { ...result, host };
    };

    it('submits preset and custom portions, remembering only server-confirmed values for the correct owner', async () => {
        const { component, fixture, host, storage } = await openEditorAsync();
        const append = vi.fn();
        component.addClick.subscribe(append);
        const presets = host.querySelectorAll<HTMLButtonElement>('.hydration-portion__preset button');
        expect(presets).toHaveLength(HYDRATION_CARD_ADD_AMOUNTS_ML.length);
        requiredItem(presets, presets.length - 1).click();
        fixture.detectChanges();
        expect(host.querySelector<HTMLInputElement>('input')?.value).toBe('500');
        fillAmount(fixture, String(portion));
        getButton(host, '.hydration-portion__save').click();
        expect(append).toHaveBeenCalledExactlyOnceWith(portion);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(storage.setJson).not.toHaveBeenCalled();
        fixture.componentRef.setInput('total', TOTAL_ML + portion);
        confirmEntry(fixture, 'receipt');
        expect(host.querySelector('.hydration-card--pouring')).toBeInstanceOf(HTMLElement);
        expect(storage.setJson).toHaveBeenCalledExactlyOnceWith('local', expect.stringContaining(alice), portion);
        expect(getButton(host, '.hydration-card__quick-action').textContent).toContain(String(portion));
        fixture.componentRef.setInput('ownerId', bob);
        fixture.detectChanges();
        expect(getButton(host, '.hydration-card__quick-action').textContent).toContain(String(VALID_ADD_AMOUNT_ML));
        fixture.componentRef.setInput('ownerId', alice);
        fixture.detectChanges();
        getButton(host, '.hydration-card__quick-action').click();
        expect(append).toHaveBeenNthCalledWith(2, portion);
    });

    it('rejects empty, fractional and out-of-range drafts, and keeps failed submissions available for retry', async () => {
        const { component, fixture, host, storage } = await openEditorAsync();
        const append = vi.fn();
        component.addClick.subscribe(append);
        for (const draft of ['', '0', '-1', '1.5', '2e3', '10001']) {
            fillAmount(fixture, draft);
            getButton(host, '.hydration-portion__save').click();
            fixture.detectChanges();
            expect(host.querySelector('fd-ui-form-error')).toBeInstanceOf(HTMLElement);
        }
        expect(append).not.toHaveBeenCalled();
        const field = fillAmount(fixture, String(portion));
        getButton(host, '.hydration-portion__save').click();
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(field.isConnected).toBe(true);
        expect(field.value).toBe(String(portion));
        expect(storage.setJson).not.toHaveBeenCalled();
        getButton(host, '.hydration-portion__save').click();
        expect(append).toHaveBeenCalledTimes(2);
    });

    it('ignores a receipt for an earlier account and invalid stored preferences', async () => {
        const { fixture, host, storage } = await openEditorAsync();
        fillAmount(fixture, String(portion));
        getButton(host, '.hydration-portion__save').click();
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        storage.getJson.mockReturnValue(-1);
        fixture.componentRef.setInput('ownerId', bob);
        confirmEntry(fixture, 'from-alice');
        expect(storage.setJson).not.toHaveBeenCalled();
        expect(getButton(host, '.hydration-card__quick-action').textContent).toContain(String(VALID_ADD_AMOUNT_ML));
    });
});

describe('Hydration editor lifecycle', () => {
    it('only closes an idle portion editor on escape and returns focus to the trigger', async () => {
        const { fixture } = await setupComponentAsync();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const escape = (): void => {
            host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
        };
        escape();
        getButton(host, '.hydration-card__custom-action').click();
        fixture.detectChanges();
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        escape();
        expect(host.querySelector('input')).toBeInstanceOf(HTMLInputElement);
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        escape();
        expect(host.querySelector('input')).toBeNull();
        expect(document.activeElement).toBe(getButton(host, '.hydration-card__custom-action'));
    });

    it('accepts a custom portion without persisting a preference for an unknown user', async () => {
        const { fixture, storage, component } = await setupComponentAsync();
        const append = vi.fn();
        component.addClick.subscribe(append);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        getButton(host, '.hydration-card__custom-action').click();
        fixture.detectChanges();
        fillAmount(fixture, String(TOTAL_ML));
        getButton(host, '.hydration-portion__save').click();
        confirmEntry(fixture, 'saved');
        expect(append).toHaveBeenCalledExactlyOnceWith(TOTAL_ML);
        expect(storage.setJson).not.toHaveBeenCalled();
    });

    it('rejects late add and deletion events when the panel is no longer editable', async () => {
        const { fixture, component } = await setupComponentAsync({ canAdd: false });
        const deleted = vi.fn();
        component.historyAction.subscribe(deleted);
        const action = { type: 'delete', id: entityId<'hydration-entry'>('water') } as const;
        fixture.detectChanges();
        component['openPanel']('portion');
        component['onHistoryAction'](action);
        expect(component['panel']()).toBe('overview');
        component['openPanel']('history');
        component['onHistoryAction'](action);
        fixture.componentRef.setInput('canAdd', true);
        component['openPanel']('history');
        fixture.componentRef.setInput('isLoading', true);
        component['onHistoryAction'](action);
        component['openPanel']('portion');
        expect(deleted.mock.calls).toEqual([[{ type: 'open' }], [{ type: 'open' }]]);
        expect(component['panel']()).toBe('history');
    });

    it('shows a preset validation error only after leaving the field', () => {
        TestBed.configureTestingModule({ imports: [HydrationPortionComponent], providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(HydrationPortionComponent);
        fixture.componentRef.setInput('initialAmount', 0);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const input = host.querySelector('input');
        expect(input?.getAttribute('aria-invalid')).toBe('false');
        input?.blur();
        fixture.detectChanges();
        expect(input?.getAttribute('aria-invalid')).toBe('true');
    });
});
