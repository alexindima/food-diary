import { afterEach, describe, expect, it, vi } from 'vitest';

import { observeReadingPosition } from './lesson-reader-position';

const HEADER_HEIGHT = 60;
const COVER_HEIGHT = 120;
const AVAILABLE_HEIGHT = 600;
const SCROLL_DISTANCE = 1000;
const FIRST_HEADING_OFFSET = 50;
const HALFWAY = 500;

describe('article reading position', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('does nothing in a detached document with no browser', () => {
        const article = document.implementation.createHTMLDocument().createElement('article');
        const update = vi.fn();
        const dispose = observeReadingPosition({ article, toolbar: undefined, headings: [], start: 0 }, update);
        dispose();
        expect(update).not.toHaveBeenCalled();
    });

    it('tracks a short article without a toolbar, scroll container or resize observer', () => {
        const article = document.createElement('article');
        const frame = vi.fn<(callback: FrameRequestCallback) => number>().mockReturnValue(1);
        vi.stubGlobal('requestAnimationFrame', frame);
        vi.stubGlobal('ResizeObserver', undefined);
        const update = vi.fn();
        const dispose = observeReadingPosition({ article, toolbar: undefined, headings: [], start: 0 }, update);
        frame.mock.calls.at(-1)?.[0](0);
        expect(update).toHaveBeenCalledWith(
            expect.objectContaining({ progress: 100, toolbarHeight: 0, viewportHeight: window.innerHeight }),
        );
        dispose();
    });

    it('starts below the cover, accounts for the sticky header and stops observing on teardown', () => {
        const viewport = document.createElement('div');
        viewport.className = 'fd-root__viewport';
        const article = document.createElement('div');
        const toolbar = document.createElement('header');
        const heading = document.createElement('h3');
        viewport.append(toolbar, article);
        article.append(heading);
        const frame = vi.fn<(callback: FrameRequestCallback) => number>().mockReturnValue(1);
        const cancel = vi.fn();
        vi.stubGlobal('requestAnimationFrame', frame);
        vi.stubGlobal('cancelAnimationFrame', cancel);
        vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, HEADER_HEIGHT + AVAILABLE_HEIGHT));
        vi.spyOn(toolbar, 'offsetHeight', 'get').mockReturnValue(HEADER_HEIGHT);
        let top = HEADER_HEIGHT + COVER_HEIGHT;
        vi.spyOn(article, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 0, AVAILABLE_HEIGHT + SCROLL_DISTANCE));
        vi.spyOn(heading, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top + FIRST_HEADING_OFFSET));
        const update = vi.fn();
        const dispose = observeReadingPosition({ article, toolbar, headings: [heading], start: -1 }, update);
        const render = (): void => {
            viewport.dispatchEvent(new Event('scroll'));
            frame.mock.calls.at(-1)?.[0](0);
        };
        render();
        expect(frame).toHaveBeenCalledTimes(1);
        expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ active: -1, progress: 0 }));
        top = HEADER_HEIGHT - HALFWAY;
        render();
        expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ active: 0, progress: 50 }));
        top = HEADER_HEIGHT - SCROLL_DISTANCE;
        render();
        expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ progress: 100 }));
        viewport.dispatchEvent(new Event('scroll'));
        dispose();
        frame.mockClear();
        expect(cancel).toHaveBeenCalledOnce();
        viewport.dispatchEvent(new Event('scroll'));
        expect(frame).not.toHaveBeenCalled();
    });
});
