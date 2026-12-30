import { signal } from '@angular/core';

export class DayActions {
    public readonly withSnack = signal(false);
    public readonly swaps = signal<readonly string[]>([]);
    public readonly lastChanged = signal<string | null>(null);

    public toggleMeal(slot: string): void {
        this.lastChanged.set(slot);
        this.swaps.update(slots => (slots.includes(slot) ? slots.filter(item => item !== slot) : [...slots, slot]));
    }
}
