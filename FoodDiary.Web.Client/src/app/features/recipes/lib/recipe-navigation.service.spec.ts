import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { RecipeNavigationService } from './recipe-navigation.service';

@Component({
    template: '',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class NavigationDestinationComponent {}

const ENTRY_ID = '6078bb84-623a-4ab7-ad78-170531fea7a4';

type Destination = {
    url: string;
    openAsync: (navigation: RecipeNavigationService) => Promise<void>;
};

const destinations: readonly Destination[] = [
    { url: '/recipes', openAsync: async navigation => navigation.navigateToRecipeListAsync() },
    { url: '/recipes/add', openAsync: async navigation => navigation.navigateToRecipeAddAsync() },
    { url: `/recipes/${ENTRY_ID}/edit`, openAsync: async navigation => navigation.navigateToRecipeEditAsync(ENTRY_ID) },
    { url: `/recipes/${ENTRY_ID}/copy`, openAsync: async navigation => navigation.navigateToRecipeCopyAsync(ENTRY_ID) },
];

describe('navigation into recipe screens', () => {
    beforeEach(async () => {
        TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: NavigationDestinationComponent }])] });
        await RouterTestingHarness.create('/recipes?scope=favorites&layout=list');
    });

    it.each(destinations)('preserves the current collection and layout when navigating to $url', async ({ url, openAsync }) => {
        await openAsync(TestBed.inject(RecipeNavigationService));
        expect(TestBed.inject(Router).url).toBe(`${url}?scope=favorites&layout=list`);
    });
});
