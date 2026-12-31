import { describe, expect, it } from 'vitest';

import { premiumAccessTour } from './premium-access-tour';

describe('Premium help', () => {
    it('explains the currently selected billing option without modifying the other tour', () => {
        const stars = premiumAccessTour(true, true);
        const card = premiumAccessTour(true, false);
        expect(stars.steps.find(step => step.target === 'premium-plans')?.descriptionKey).toBe('STARS_DESCRIPTION');
        expect(card.steps.find(step => step.target === 'premium-plans')?.descriptionKey).toBe('PLANS_DESCRIPTION');
    });

    it('describes the subscription details when the purchase form is absent', () => {
        const tour = premiumAccessTour(false, true);
        expect(tour.steps.find(step => step.target === 'premium-details')?.descriptionKey).toBe('DETAILS_DESCRIPTION');
        expect(tour.steps.some(step => step.target === 'premium-plans')).toBe(false);
    });
});
