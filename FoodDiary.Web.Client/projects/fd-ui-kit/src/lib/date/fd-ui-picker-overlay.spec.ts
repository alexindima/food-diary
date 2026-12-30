import { CdkConnectedOverlay } from '@angular/cdk/overlay';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiDateInputComponent } from '../date-input/fd-ui-date-input';
import { FdUiTimeInputComponent } from '../time-input/fd-ui-time-input';

afterEach(() => {
    vi.restoreAllMocks();
});

it.each([
    { field: 'date', screenWidth: 390, start: 146, panelWidth: 288 },
    { field: 'time', screenWidth: 390, start: 284, panelWidth: 192 },
    { field: 'date', screenWidth: 320, start: 90, panelWidth: 288 },
])('keeps the $field popup inside a $screenWidth px viewport', ({ field, screenWidth, start, panelWidth }) => {
    const margin = 8;
    const screenHeight = 844;
    const inputTop = 409;
    const inputWidth = 80;
    const inputHeight = 40;
    const panelHeight = 342;
    const anchor = new DOMRect(start, inputTop, inputWidth, inputHeight);
    const panel = new DOMRect(0, 0, panelWidth, panelHeight);
    // jsdom has no layout. Give the real CDK strategy the input and popup geometry.
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(screenWidth);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(screenHeight);
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent<FdUiDateInputComponent | FdUiTimeInputComponent>(
        field === 'date' ? FdUiDateInputComponent : FdUiTimeInputComponent,
    );
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const input = root.querySelector('input');
    const popup = fixture.debugElement.queryAllNodes(By.directive(CdkConnectedOverlay))[0]?.injector.get(CdkConnectedOverlay);
    if (input === null || popup === undefined) {
        throw new Error('Missing picker input or overlay');
    }
    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(anchor);
    input.click();
    fixture.detectChanges();
    const pane = popup.overlayRef.overlayElement;
    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue(panel);
    popup.overlayRef.updatePosition();

    const { left, right } = pane.style;
    const x = left.length > 0 ? Number.parseFloat(left) : screenWidth - Number.parseFloat(right) - panelWidth;
    expect(x).toBeGreaterThanOrEqual(margin);
    expect(x + panelWidth).toBeLessThanOrEqual(screenWidth - margin);
});
