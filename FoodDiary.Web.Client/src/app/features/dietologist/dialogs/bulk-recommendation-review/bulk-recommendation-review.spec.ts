import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { BulkRecommendationReviewComponent } from './bulk-recommendation-review';

describe('BulkRecommendationReviewComponent', () => {
    it('shows all recipients and multiline text as text', () => {
        TestBed.configureTestingModule({
            imports: [BulkRecommendationReviewComponent],
            providers: [provideTranslateTesting()],
        });
        const fixture = TestBed.createComponent(BulkRecommendationReviewComponent);
        fixture.componentRef.setInput('data', {
            recipients: [
                {
                    id: entityId<'user'>('first'),
                    invitationId: entityId<'dietologist-invitation'>('a'),
                    label: 'Анна',
                    email: 'first@example.test',
                },
                {
                    id: entityId<'user'>('second'),
                    invitationId: entityId<'dietologist-invitation'>('b'),
                    label: 'John',
                    email: 'second@example.test',
                },
            ],
            text: 'First line\n<script>test</script>',
        });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(Array.from(root.querySelectorAll('li')).map(item => item.textContent)).toEqual([
            expect.stringContaining('Анна'),
            expect.stringContaining('John'),
        ]);
        expect(root.textContent).toContain('first@example.test');
        expect(root.textContent).toContain('second@example.test');
        expect(root.querySelector('.bulk-review__text')?.textContent).toBe('First line\n<script>test</script>');
        expect(root.querySelector('script')).toBeNull();
    });
});
