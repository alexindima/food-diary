import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PublicAuthNavigationService } from '../../lib/public-auth-navigation.service';
import { HeroComponent } from './hero';

type MealExample = {
    root: HTMLElement;
    navigation: { navigateAsync: Mock };
    tabs: NodeListOf<HTMLButtonElement>;
    less: HTMLButtonElement;
    more: HTMLButtonElement;
    click: (button: HTMLButtonElement) => void;
    totals: () => string[];
};

function render(): MealExample {
    const navigation = { navigateAsync: vi.fn().mockResolvedValue(void 0) };
    TestBed.configureTestingModule({
        imports: [HeroComponent],
        providers: [provideRouter([]), provideTranslateTesting(), { provide: PublicAuthNavigationService, useValue: navigation }],
    });
    const fixture = TestBed.createComponent(HeroComponent);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const buttons = root.querySelectorAll<HTMLButtonElement>('.sample__adjust button');
    const tabs = root.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    const click = (button: HTMLButtonElement): void => {
        button.click();
        fixture.detectChanges();
    };
    const totals = (): string[] => Array.from(root.querySelectorAll('dd'), cell => cell.textContent.split(' ')[0] ?? '');
    return { root, navigation, tabs, less: requiredItem(buttons, 0), more: requiredItem(buttons, 1), click, totals };
}

describe('Hero meal example', () => {
    it('recalculates all four values and remembers each portion without starting sign-up', () => {
        const { root, navigation, tabs, less, more, click, totals } = render();
        expect(totals()).toEqual(['504', '30', '24', '42']);
        click(less);
        expect(totals()).toEqual(['420', '25', '20', '35']);
        click(requiredItem(tabs, 0));
        expect(totals()).toEqual(['280', '16', '8', '36']);
        click(more);
        expect(totals()).toEqual(['350', '20', '10', '45']);
        click(requiredItem(tabs, 2));
        expect(totals()).toEqual(['360', '30', '20', '15']);
        click(requiredItem(tabs, 1));
        expect(totals()).toEqual(['420', '25', '20', '35']);
        expect(navigation.navigateAsync).not.toHaveBeenCalled();
        click(requiredItem(root.querySelectorAll<HTMLButtonElement>('.hero__cta--primary button'), 0));
        expect(navigation.navigateAsync).toHaveBeenCalledWith('register');
    });

    it('disables the buttons at the minimum and maximum portions', () => {
        const { less, more, click, totals } = render();
        const stepsToMinimum = 5;
        const stepsToMaximum = 11;
        for (let i = 0; i < stepsToMinimum; i++) {
            click(less);
        }
        expect(less.disabled).toBe(true);
        expect(totals()).toEqual(['84', '5', '4', '7']);
        for (let i = 0; i < stepsToMaximum; i++) {
            click(more);
        }
        expect(more.disabled).toBe(true);
        expect(totals()).toEqual(['1008', '60', '48', '84']);
    });
});
