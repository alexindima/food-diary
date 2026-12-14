import { requiredItem } from './required-item';
export function findDialogAction(host: HTMLElement, label: string): HTMLButtonElement {
    const actions = Array.from(host.querySelectorAll('button')).filter(button => {
        const text = button.querySelector('.fd-ui-button__label') ?? button;
        return text.textContent.trim() === label;
    });
    if (actions.length !== 1) {
        throw new Error(`Expected one dialog action "${label}", found ${actions.length}`);
    }
    return requiredItem(actions, 0);
}
