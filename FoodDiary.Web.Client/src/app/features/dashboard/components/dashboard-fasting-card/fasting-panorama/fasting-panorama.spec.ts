import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { HOURS_PER_DAY, MINUTES_PER_HOUR } from '../../../../../shared/lib/time.constants';
import { FastingPanoramaComponent } from './fasting-panorama';

const EVENING_HOUR = 19;
const NOON = (HOURS_PER_DAY / 2) * MINUTES_PER_HOUR;
const EVENING = EVENING_HOUR * MINUTES_PER_HOUR;
const FIRST_MINUTE = 0;

describe('FastingPanoramaComponent', () => {
    it('updates daylight, stars and celestial position when the local minute changes', () => {
        const fixture = TestBed.createComponent(FastingPanoramaComponent);
        const scene = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('minuteOfDay', NOON);
        fixture.detectChanges();

        expect(scene.getAttribute('aria-hidden')).toBe('true');
        expect(scene.querySelector('[id]')).toBeNull();
        expect(scene.style.getPropertyValue('--sun')).toBe('1');
        expect(scene.style.getPropertyValue('--stars')).toBe('0');
        expect(scene.querySelector('.spark')).toBeNull();
        expect(scene.style.getPropertyValue('--birds')).toBe('1');
        const noonArc = scene.style.getPropertyValue('--arc');
        const noonSky = scene.style.getPropertyValue('--sky');

        fixture.componentRef.setInput('minuteOfDay', EVENING);
        fixture.detectChanges();
        expect(scene.style.getPropertyValue('--arc')).not.toBe(noonArc);
        expect(scene.style.getPropertyValue('--sky')).not.toBe(noonSky);

        fixture.componentRef.setInput('minuteOfDay', FIRST_MINUTE);
        fixture.detectChanges();
        expect(scene.style.getPropertyValue('--sun')).toBe('0');
        expect(scene.style.getPropertyValue('--stars')).toBe('1');
        expect(scene.querySelector('.spark')).not.toBeNull();
        expect(scene.style.getPropertyValue('--birds')).toBe('0');
    });

    it('changes the daytime landscape for the eating window without changing the clock', () => {
        const fixture = TestBed.createComponent(FastingPanoramaComponent);
        const scene = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('minuteOfDay', NOON);
        fixture.detectChanges();
        const fastingSky = scene.style.getPropertyValue('--sky');
        const arc = scene.style.getPropertyValue('--arc');

        fixture.componentRef.setInput('eating', true);
        fixture.detectChanges();
        expect(scene.style.getPropertyValue('--sky')).not.toBe(fastingSky);
        expect(scene.style.getPropertyValue('--arc')).toBe(arc);
    });
});
