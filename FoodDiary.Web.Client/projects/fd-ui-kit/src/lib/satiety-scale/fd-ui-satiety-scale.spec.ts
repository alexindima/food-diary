import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { DEFAULT_SATIETY_LEVELS, FdUiSatietyScaleComponent } from './fd-ui-satiety-scale';

const LEVEL_COUNT = 5;
const LOW_LEVEL_INDEX = 1;
const DISABLED_LEVEL_INDEX = 2;
const SELECTED_LEVEL_INDEX = 3;
const HIGH_LEVEL_INDEX = 4;
const SELECTED_LEVEL = 4;
const HIGH_LEVEL = 5;

let component: FdUiSatietyScaleComponent;
let fixture: ComponentFixture<FdUiSatietyScaleComponent>;

const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
const buttons = (): NodeListOf<HTMLButtonElement> => host().querySelectorAll<HTMLButtonElement>('.satiety-scale__option');
const container = (): HTMLElement => {
    const element = host().querySelector<HTMLElement>('.satiety-scale');
    if (element === null) {
        throw new Error('Expected satiety scale container to exist.');
    }

    return element;
};

describe('FdUiSatietyScaleComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiSatietyScaleComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiSatietyScaleComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    registerRenderingTests();
    registerValueAccessorTests();
    registerInteractionTests();
    registerLayoutTests();
});

function registerRenderingTests(): void {
    describe('rendering', () => {
        it('should render 5 levels', () => {
            const levelButtons = buttons();
            expect(levelButtons).toHaveLength(LEVEL_COUNT);
            expect(DEFAULT_SATIETY_LEVELS).toHaveLength(LEVEL_COUNT);
        });
    });
}

function registerValueAccessorTests(): void {
    describe('signal form control', () => {
        it('should write value from model', () => {
            component.value.set(HIGH_LEVEL);
            fixture.detectChanges();

            expect(component.value()).toBe(HIGH_LEVEL);

            const levelButtons = buttons();
            const selectedButton = requiredItem(levelButtons, HIGH_LEVEL_INDEX);
            expect(selectedButton.classList).toContain('satiety-scale__option--selected');
        });

        it('should mark selected level', () => {
            component.value.set(SELECTED_LEVEL);
            fixture.detectChanges();

            const levelButtons = buttons();
            expect(levelButtons).toHaveLength(LEVEL_COUNT);
            for (let i = 0; i < levelButtons.length; i++) {
                if (i === SELECTED_LEVEL_INDEX) {
                    expect(requiredItem(levelButtons, i).classList).toContain('satiety-scale__option--selected');
                } else {
                    expect(requiredItem(levelButtons, i).classList).not.toContain('satiety-scale__option--selected');
                }
            }
        });

        it('should write null value', () => {
            component.value.set(HIGH_LEVEL);
            fixture.detectChanges();
            expect(component.value()).toBe(HIGH_LEVEL);

            component.value.set(null);
            fixture.detectChanges();
            expect(component.value()).toBeNull();

            const selected = host().querySelectorAll<HTMLButtonElement>('.satiety-scale__option--selected');
            expect(selected).toHaveLength(0);
        });
    });
}

function registerInteractionTests(): void {
    describe('interaction', () => {
        it('should select level on click', () => {
            const levelButtons = buttons();
            requiredItem(levelButtons, SELECTED_LEVEL_INDEX).click();
            fixture.detectChanges();

            expect(component.value()).toBe(SELECTED_LEVEL);
        });

        it('should not select when disabled', () => {
            const button = requiredItem(buttons(), DISABLED_LEVEL_INDEX);
            fixture.componentRef.setInput('disabled', true);
            button.click();
            expect(component.value()).toBeNull();
            expect(component.touched()).toBe(false);

            fixture.detectChanges();
            expect(button.disabled).toBe(true);
            expect(host().querySelector('[role="radiogroup"]')?.getAttribute('aria-disabled')).toBe('true');
        });

        it('should mark touched when level is selected', () => {
            const levelButtons = buttons();
            requiredItem(levelButtons, LOW_LEVEL_INDEX).click();

            expect(component.touched()).toBe(true);
        });

        it('notifies the form when a level loses focus without committing any selection', () => {
            const touch = vi.fn<() => void>();
            const selected = vi.fn<(level: number) => void>();
            component.touch.subscribe(touch);
            component.levelSelected.subscribe(selected);
            const button = requiredItem(buttons(), LOW_LEVEL_INDEX);
            button.focus();
            expect(document.activeElement).toBe(button);
            expect(component.touched()).toBe(false);

            button.blur();
            expect(component.touched()).toBe(true);
            expect(touch).toHaveBeenCalledOnce();
            expect(component.value()).toBeNull();
            expect(selected).not.toHaveBeenCalled();
        });

        it('should emit levelSelected output on click', () => {
            const emitSpy = vi.spyOn(component['levelSelected'], 'emit');

            const levelButtons = buttons();
            requiredItem(levelButtons, HIGH_LEVEL_INDEX).click();

            expect(emitSpy).toHaveBeenCalledWith(HIGH_LEVEL);
        });
    });
}

function registerLayoutTests(): void {
    describe('layout', () => {
        it('should apply grid layout class by default', () => {
            const scale = container();
            expect(scale.classList).toContain('satiety-scale--grid');
            expect(scale.classList).not.toContain('satiety-scale--vertical');
        });

        it('should apply vertical layout class', () => {
            fixture.componentRef.setInput('layout', 'vertical');
            fixture.detectChanges();

            const scale = container();
            expect(scale.classList).toContain('satiety-scale--vertical');
            expect(scale.classList).not.toContain('satiety-scale--grid');
        });
    });
}
