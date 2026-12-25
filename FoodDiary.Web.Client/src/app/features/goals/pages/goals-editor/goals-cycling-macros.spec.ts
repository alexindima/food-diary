import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { GoalsCyclingMacrosComponent } from './goals-cycling-macros';

describe('GoalsCyclingMacrosComponent', () => {
    it('distinguishes an unfinished amount from zero and reformats grams after switching language', async () => {
        await TestBed.configureTestingModule({
            imports: [GoalsCyclingMacrosComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        await firstValueFrom(translate.use('ru'));
        const fixture = TestBed.createComponent(GoalsCyclingMacrosComponent);
        fixture.componentRef.setInput('macros', [
            { key: 'protein', labelKey: 'GOALS_PAGE.MACROS.PROTEIN', value: 0, icon: 'fitness_center', accent: 'teal' },
            { key: 'fats', labelKey: 'GOALS_PAGE.MACROS.FATS', value: 108.89, icon: 'water_drop', accent: 'orange' },
            { key: 'carbs', labelKey: 'GOALS_PAGE.MACROS.CARBS', value: null, icon: 'grass', accent: 'blue' },
        ]);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const amounts = (): string[] => [...host.querySelectorAll('strong')].map(item => item.textContent);
        expect(amounts()).toEqual(['0', '108,89', '—']);
        expect(host.querySelector('[data-key="protein"] small')?.textContent).toContain('GENERAL.UNITS.G');
        expect(host.querySelector('[data-key="carbs"] small')).toBeNull();

        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();
        expect(amounts()).toEqual(['0', '108.89', '—']);
    });
});
