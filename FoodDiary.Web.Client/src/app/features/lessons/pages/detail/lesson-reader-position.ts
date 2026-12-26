export type ReadingPosition = {
    progress: number;
    active: number;
    toolbarHeight: number;
    viewportHeight: number;
};

const PERCENT = 100;
const HEADING_LEEWAY = 32;

type ReaderElements = {
    article: HTMLElement;
    toolbar: HTMLElement | undefined;
    headings: readonly HTMLElement[];
    start: number;
};

export function observeReadingPosition(
    { article, toolbar, headings, start }: ReaderElements,
    update: (position: ReadingPosition) => void,
): () => void {
    const browser = article.ownerDocument.defaultView;
    if (browser === null || typeof browser.requestAnimationFrame !== 'function') {
        return () => undefined;
    }

    const viewport = article.closest<HTMLElement>('.fd-root__viewport');
    const scroller = viewport ?? browser;
    let frame: number | undefined;

    const viewportRect = (): Pick<DOMRect, 'top' | 'height'> =>
        viewport?.getBoundingClientRect() ?? { top: 0, height: browser.innerHeight };
    function measure(): void {
        frame = undefined;
        const rect = article.getBoundingClientRect();
        const frameRect = viewportRect();
        const toolbarHeight = toolbar?.offsetHeight ?? 0;
        const viewportHeight = frameRect.height;
        const top = frameRect.top + toolbarHeight;
        const distance = rect.height - (viewportHeight - toolbarHeight);
        const ratio = distance > 0 ? (top - rect.top) / distance : Number(rect.bottom <= frameRect.top + viewportHeight);
        const progress = Math.round(Math.max(0, Math.min(1, ratio)) * PERCENT);
        let active = start;
        for (const [index, heading] of headings.entries()) {
            if (progress < PERCENT && heading.getBoundingClientRect().top > top + HEADING_LEEWAY) {
                break;
            }
            active = index;
        }
        update({ progress, active, toolbarHeight, viewportHeight });
    }

    const schedule = (): void => {
        frame ??= browser.requestAnimationFrame(measure);
    };
    const observer = typeof browser.ResizeObserver === 'function' ? new browser.ResizeObserver(schedule) : null;
    observer?.observe(article);
    if (toolbar !== undefined) {
        observer?.observe(toolbar);
    }
    if (viewport !== null) {
        observer?.observe(viewport);
    }
    scroller.addEventListener('scroll', schedule, { passive: true });
    browser.addEventListener('resize', schedule);
    schedule();
    return () => {
        observer?.disconnect();
        scroller.removeEventListener('scroll', schedule);
        browser.removeEventListener('resize', schedule);
        if (frame !== undefined) {
            browser.cancelAnimationFrame(frame);
        }
    };
}
