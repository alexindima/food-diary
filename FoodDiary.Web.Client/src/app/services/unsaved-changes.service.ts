import { Service } from '@angular/core';

export type UnsavedChangesHandler = {
    hasChanges: () => boolean;
    pendingAutosave?: () => Promise<void> | null;
    save: () => void | boolean | Promise<boolean>;
    discard: () => void;
};

@Service()
export class UnsavedChangesService {
    private handler: UnsavedChangesHandler | null = null;

    public register(handler: UnsavedChangesHandler): void {
        this.handler = handler;
    }

    public clear(handler?: UnsavedChangesHandler): void {
        if (handler === undefined || this.handler === handler) {
            this.handler = null;
        }
    }

    public getHandler(): UnsavedChangesHandler | null {
        return this.handler;
    }
}
