import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { MediaCardComponent } from './media-card';

describe('MediaCardComponent', () => {
    it('applies a single shared surface directly to the media grid', async () => {
        await TestBed.configureTestingModule({
            imports: [MediaCardComponent],
        }).compileComponents();

        const fixture = TestBed.createComponent(MediaCardComponent);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('.fd-ui-card-surface')).toHaveLength(1);
        expect(host.querySelector(':scope > .media-card.fd-ui-card-surface')).toBeInstanceOf(HTMLDivElement);
    });
});
