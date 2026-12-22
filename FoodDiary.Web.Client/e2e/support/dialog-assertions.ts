import { expect, type Locator } from '@playwright/test';

const focusRingWidth = 3;

export async function expectDialogInputFocusRingAsync(dialog: Locator): Promise<void> {
    // Focus shadows do not contribute to scrollWidth. Check both edges of the scrollport.
    const clearance = await dialog.locator('.fd-ui-input__control-wrap:focus-within').evaluate(control => {
        const scrollport = control.closest('.fd-ui-dialog__body');
        if (scrollport === null) {
            throw new Error('Expected the focused field inside the dialog body');
        }
        const left = scrollport.getBoundingClientRect().left + scrollport.clientLeft;
        const bounds = control.getBoundingClientRect();
        return Math.min(bounds.left - left, left + scrollport.clientWidth - bounds.right);
    });
    expect(clearance).toBeGreaterThanOrEqual(focusRingWidth);
}
