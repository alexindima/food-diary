import { DestroyRef, effect, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { catchError, firstValueFrom, type Observable, of, Subject, takeUntil, throwError } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import type { ShoppingListId } from '../../../shared/models/semantics/entity-id';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingList, ShoppingListItemDto } from '../../../shared/models/shopping-list.data';
import { PublicAuthDialogService } from '../../public/contracts/auth-dialog';
import { isMissingShoppingList, ShoppingListService } from '../api/shopping-list.service';
import type {
    ShoppingListPickerComponent,
    ShoppingListPickerData,
    ShoppingListTarget,
} from '../dialogs/shopping-list-picker/shopping-list-picker';
import { mapShoppingListItemToDto } from './shopping-list-item.mapper';
import { appendShoppingItems } from './shopping-list-merge';

type ShoppingListPickerLoader = () => Promise<{ ShoppingListPickerComponent: typeof ShoppingListPickerComponent }>;
type IngredientEntry = {
    index: number;
    item: ShoppingListItemDto;
    /** Only measured recipe entries opt into top-ups. Plain entries are added once per destination. */
    requiredAmount?: number;
    portionNote?: (amount: number) => string;
};

const AMOUNT_PRECISION = 14;

function pendingEntry(entry: IngredientEntry, saved: number | undefined): IngredientEntry[] {
    if (saved === undefined) {
        return [entry];
    }
    if (entry.requiredAmount === undefined || entry.requiredAmount <= saved) {
        return [];
    }
    // Keep the requested total for the next comparison and transfer only the difference.
    const amount = Number((entry.requiredAmount - saved).toPrecision(AMOUNT_PRECISION));
    const quantity = entry.portionNote === undefined ? { amount } : { note: entry.portionNote(amount) };
    return [{ ...entry, item: { ...entry.item, ...quantity } }];
}

export const SHOPPING_LIST_PICKER_LOADER = new InjectionToken<ShoppingListPickerLoader>('ShoppingListPickerLoader', {
    factory: (): ShoppingListPickerLoader => async (): ReturnType<ShoppingListPickerLoader> =>
        import('../dialogs/shopping-list-picker/shopping-list-picker'),
});

@Injectable()
export class ShoppingListAddFacade {
    private readonly api = inject(ShoppingListService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly loadPicker = inject(SHOPPING_LIST_PICKER_LOADER);
    private readonly auth = inject(AuthService);
    private readonly authDialog = inject(PublicAuthDialogService);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly scopeChanged = new Subject<void>();
    private scope = '';
    private scopeRevision = 0;
    private name = '';
    private closePicker: (() => void) | undefined;
    private readonly added = signal<ReadonlyMap<string, number>>(new Map());
    public readonly target = signal<ShoppingListTarget | null>(null);
    public readonly busy = signal(false);
    public readonly message = signal<string | null>(null);
    private previewRevision: string | null = null;
    public readonly previewTarget = signal<ShoppingListTarget | null>(null);
    public readonly confirmed = signal(false);

    public constructor() {
        this.sessionEvents.sessionEnded$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.replaceScope();
        });
        this.destroyRef.onDestroy(() => {
            this.closePicker?.();
        });
        effect(() => {
            if (!this.auth.isAuthenticated()) {
                this.reset();
            }
        });
    }
    public setScope(scope: string, name: string): void {
        if (scope !== this.scope) {
            this.scope = scope;
            this.replaceScope();
        }
        this.name = name;
    }
    public isAdded(key: number): boolean {
        return this.addedAmount(key) !== undefined;
    }
    public addedAmount(key: number): number | undefined {
        return this.added().get(`${this.currentListId()}:${key}`);
    }
    private currentListId(): ShoppingListId | null {
        return this.target()?.id ?? null;
    }
    public async chooseAsync(): Promise<void> {
        if (this.busy()) {
            return;
        }
        this.busy.set(true);
        this.message.set(null);
        const scopeRevision = this.scopeRevision;
        try {
            await this.authenticateAsync();
            if (this.isCurrent(scopeRevision)) {
                await this.chooseTargetAsync(scopeRevision);
            }
        } catch {
            if (this.isCurrent(scopeRevision)) {
                this.message.set('PUBLIC_RECIPES.SHOPPING_ERROR');
            }
        } finally {
            this.finishOperation(scopeRevision);
        }
    }
    private canReview(): boolean {
        return !this.busy() && !this.confirmed() && this.auth.isAuthenticated();
    }

    private async reviewTargetAsync(target: ShoppingListTarget, revision: number): Promise<void> {
        if (target.id === null) {
            this.previewTarget.set(target);
            return;
        }
        const list = await this.readForScopeAsync(this.api.getById(target.id));
        if (!this.isCurrent(revision)) {
            return;
        }
        if (target.id !== list?.id || list.revision.trim() === '') {
            this.message.set('PUBLIC_RECIPES.SHOPPING_ERROR');
            return;
        }
        this.previewRevision = list.revision;
        this.previewTarget.set({ id: list.id, name: list.name });
    }

    public async previewAsync(): Promise<void> {
        if (!this.canReview()) {
            return;
        }
        this.busy.set(true);
        this.message.set(null);
        this.previewTarget.set(null);
        this.previewRevision = null;
        const revision = this.scopeRevision;
        try {
            const target = await this.chooseTargetAsync(revision);
            if (target === null || !this.isCurrent(revision)) {
                return;
            }
            await this.reviewTargetAsync(target, revision);
        } catch {
            if (this.isCurrent(revision)) {
                this.message.set('PUBLIC_RECIPES.SHOPPING_ERROR');
            }
        } finally {
            this.finishOperation(revision);
        }
    }

    public async confirmAsync(items: Array<{ name: string; amountText: string | null }>, key: string): Promise<void> {
        const target = this.previewTarget();
        if (target === null || items.length === 0 || !this.canReview() || key.trim() === '') {
            return;
        }
        const revision = this.scopeRevision;
        this.busy.set(true);
        try {
            const list =
                target.id === null
                    ? await this.readForScopeAsync(
                          this.api.create(
                              { name: target.name, items: items.map(item => ({ name: item.name, note: item.amountText })) },
                              key,
                          ),
                      )
                    : await this.readForScopeAsync(this.api.append(target.id, this.previewRevision ?? '', items, key));
            if (this.isCurrent(revision)) {
                this.previewTarget.set({ id: list.id, name: list.name });
                this.confirmed.set(true);
            }
        } catch {
            if (this.isCurrent(revision)) {
                this.previewTarget.set(null);
                this.message.set('PUBLIC_RECIPES.SHOPPING_ERROR');
            }
        } finally {
            this.finishOperation(revision);
        }
    }

    public async addAsync(key: number, item: ShoppingListItemDto, requiredAmount?: number): Promise<void> {
        await this.addItemsAsync([{ index: key, item, requiredAmount }]);
    }
    public async addAllAsync(entries: IngredientEntry[]): Promise<void> {
        await this.addItemsAsync(entries, true);
    }
    private async addItemsAsync(entries: IngredientEntry[], confirm = false): Promise<void> {
        const added = this.added();
        const remaining = (listId: ShoppingListId | null): IngredientEntry[] =>
            entries.flatMap(entry => pendingEntry(entry, listId === null ? undefined : added.get(`${listId}:${entry.index}`)));
        const first = remaining(this.currentListId()).at(0);
        if (first === undefined || this.busy()) {
            return;
        }
        this.busy.set(true);
        this.message.set(null);
        const scopeRevision = this.scopeRevision;
        try {
            // The picker can switch to another list. Count and save against the same full recipe and destination.
            const target = await this.prepareAsync(scopeRevision, first.item, confirm ? (id): number => remaining(id).length : undefined);
            if (target === null || !this.isCurrent(scopeRevision)) {
                return;
            }
            const pending = remaining(target.id);
            if (pending.length === 0) {
                return;
            }
            const list = await this.saveAsync(
                scopeRevision,
                target,
                pending.map(entry => entry.item),
            );
            this.applySavedAddition(scopeRevision, list, pending);
        } catch {
            this.message.update(message => (this.isCurrent(scopeRevision) ? 'PUBLIC_RECIPES.SHOPPING_ERROR' : message));
        } finally {
            this.finishOperation(scopeRevision);
        }
    }
    private applySavedAddition(scopeRevision: number, list: ShoppingList | null, entries: readonly IngredientEntry[]): void {
        if (list === null || !this.isCurrent(scopeRevision)) {
            return;
        }
        this.target.set({ id: list.id, name: list.name });
        this.added.update(added => {
            const next = new Map(added);
            for (const entry of entries) {
                next.set(`${list.id}:${entry.index}`, entry.requiredAmount ?? 0);
            }
            return next;
        });
        this.message.set('PUBLIC_RECIPES.SHOPPING_SUCCESS');
    }
    private async saveAsync(scopeRevision: number, target: ShoppingListTarget, items: ShoppingListItemDto[]): Promise<ShoppingList | null> {
        return target.id === null
            ? firstValueFrom(this.api.create({ name: target.name, items: appendShoppingItems([], items) }))
            : this.appendAsync(scopeRevision, entityId<'shopping-list'>(target.id), items);
    }
    private async prepareAsync(
        scopeRevision: number,
        item: ShoppingListItemDto,
        countForList: ShoppingListPickerData['countForList'],
    ): Promise<ShoppingListTarget | null> {
        await this.authenticateAsync();
        if (!this.isCurrent(scopeRevision)) {
            return null;
        }
        return countForList !== undefined
            ? this.chooseTargetAsync(scopeRevision, undefined, countForList)
            : (this.target() ?? this.chooseTargetAsync(scopeRevision, item));
    }
    private async appendAsync(scopeRevision: number, id: ShoppingListId, items: ShoppingListItemDto[]): Promise<ShoppingList | null> {
        const list = await this.readForScopeAsync(
            this.api.getById(id).pipe(catchError((error: unknown) => (isMissingShoppingList(error) ? of(null) : throwError(() => error)))),
        );
        if (!this.isCurrent(scopeRevision)) {
            return null;
        }
        if (list === null) {
            this.target.set(null);
            throw new Error('Shopping list unavailable');
        }
        return firstValueFrom(
            this.api.update(id, {
                expectedRevision: list.revision,
                items: appendShoppingItems(list.items.map(mapShoppingListItemToDto), items),
            }),
        );
    }
    private async chooseTargetAsync(
        scopeRevision: number,
        item?: ShoppingListItemDto,
        countForList?: ShoppingListPickerData['countForList'],
    ): Promise<ShoppingListTarget | null> {
        const lists = await this.readForScopeAsync(this.api.getSelectionPage());
        if (!this.isCurrent(scopeRevision)) {
            return null;
        }
        const { ShoppingListPickerComponent: picker } = await this.loadPicker();
        if (!this.isCurrent(scopeRevision)) {
            return null;
        }
        const ref = this.dialogs.open<ShoppingListPickerComponent, ShoppingListPickerData, ShoppingListTarget>(picker, {
            preset: 'form',
            autoFocus: (this.target()?.id ?? null) === null ? 'fd-ui-input input' : 'first-tabbable',
            data: { lists, name: this.name, selected: this.target(), item, countForList },
        });
        this.closePicker = (): void => {
            this.closePicker = undefined;
            ref.close();
        };
        try {
            const target = await firstValueFrom(ref.afterClosed());
            if (target === undefined || !this.isCurrent(scopeRevision)) {
                return null;
            }
            this.target.set(target);
            return target;
        } finally {
            if (scopeRevision === this.scopeRevision) {
                this.closePicker = undefined;
            }
        }
    }
    private async readForScopeAsync<T>(response: Observable<T>): Promise<T> {
        return firstValueFrom(response.pipe(takeUntil(this.scopeChanged), takeUntilDestroyed(this.destroyRef)));
    }
    private async authenticateAsync(): Promise<void> {
        if (!this.auth.isAuthenticated()) {
            const ref = await this.authDialog.openAsync({ mode: 'login', returnUrl: this.router.url, destroyRef: this.destroyRef });
            if (ref !== null) {
                await firstValueFrom(ref.afterClosed());
            }
        }
    }
    private isCurrent(scopeRevision: number): boolean {
        return scopeRevision === this.scopeRevision && !this.destroyRef.destroyed && this.auth.isAuthenticated();
    }

    private replaceScope(): void {
        this.scopeRevision += 1;
        this.scopeChanged.next();
        this.reset();
        this.busy.set(false);
    }

    private finishOperation(scopeRevision: number): void {
        if (scopeRevision === this.scopeRevision) {
            this.busy.set(false);
        }
    }

    private reset(): void {
        this.previewTarget.set(null);
        this.confirmed.set(false);
        this.previewRevision = null;
        this.closePicker?.();
        this.target.set(null);
        this.added.set(new Map());
        this.message.set(null);
    }
}
