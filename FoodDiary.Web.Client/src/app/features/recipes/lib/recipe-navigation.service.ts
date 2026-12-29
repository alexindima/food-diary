import { Location, PlatformLocation } from '@angular/common';
import { inject, Service } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, type Params, RedirectCommand, Router } from '@angular/router';
import { filter, firstValueFrom, Subject } from 'rxjs';

import { getNumberProperty, getRecordProperty, getStringProperty, isRecord } from '../../../shared/lib/unknown-value.utils';

@Service()
export class RecipeNavigationService {
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly platformLocation = inject(PlatformLocation);
    private readonly refresh = new Subject<void>();
    public readonly refreshRequested = this.refresh.asObservable();

    public rejectEditor(queryParams: Params): RedirectCommand {
        const list = this.router.createUrlTree(['/recipes'], { queryParams });
        if (this.router.url === this.router.serializeUrl(list)) {
            // A redirect to the current URL reuses the list, so its initial request will not run again.
            this.refresh.next();
        }
        return new RedirectCommand(list, { replaceUrl: true });
    }

    public async navigateToRecipeListAsync(): Promise<void> {
        const list = this.router.createUrlTree(['/recipes'], { queryParamsHandling: 'preserve' });
        await this.waitForDialogReleaseAsync();
        const state = this.location.getState();
        if (getStringProperty(state, 'recipeListUrl') === this.router.serializeUrl(list)) {
            // Keep the editor's discard confirmation valid until the popstate guard has actually run.
            const returned = firstValueFrom(
                this.router.events.pipe(
                    filter(
                        event =>
                            event instanceof NavigationEnd ||
                            event instanceof NavigationCancel ||
                            event instanceof NavigationError ||
                            event instanceof NavigationSkipped,
                    ),
                ),
            );
            this.location.back();
            await returned;
            return;
        }
        // A direct editor URL has no known preceding list. Never go back to an unrelated page.
        const recipeScroll = this.readScroll();
        await this.router.navigateByUrl(list, {
            replaceUrl: true,
            state: recipeScroll === undefined ? undefined : { recipeScroll },
            scroll: recipeScroll === undefined ? undefined : 'manual',
        });
    }

    public async navigateToRecipeAddAsync(): Promise<void> {
        await this.openEditorAsync(['/recipes/add']);
    }

    public async navigateToRecipeEditAsync(id: string): Promise<void> {
        await this.openEditorAsync(['/recipes', id, 'edit']);
    }

    public async navigateToRecipeCopyAsync(id: string): Promise<void> {
        await this.openEditorAsync(['/recipes', id, 'copy']);
    }

    private async openEditorAsync(commands: string[]): Promise<void> {
        const origin = this.router.url;
        const recipeScroll = this.readScroll();
        await this.waitForDialogReleaseAsync();
        if (this.router.url !== origin) {
            return;
        }
        const list = this.router.createUrlTree(['/recipes'], { queryParamsHandling: 'preserve' });
        const fromList = origin === this.router.serializeUrl(list);
        if (fromList && recipeScroll !== undefined && recipeScroll !== this.readScroll()) {
            const state = this.location.getState();
            this.location.replaceState(origin, '', { ...(isRecord(state) ? state : {}), recipeScroll });
        }
        await this.router.navigate(commands, {
            queryParamsHandling: 'preserve',
            state: { recipeScroll, recipeListUrl: fromList ? origin : undefined },
        });
    }

    private readScroll(): number | undefined {
        const recipeScroll = getNumberProperty(this.location.getState(), 'recipeScroll');
        return recipeScroll !== undefined && Number.isFinite(recipeScroll) && recipeScroll >= 0 ? recipeScroll : undefined;
    }

    private async waitForDialogReleaseAsync(): Promise<void> {
        // fd-ui-kit releases the temporary same-URL entry after dialog callbacks.
        // Its popstate is hidden from Angular Location. An entry already present at
        // route activation (e.g. after a reload) has no live dialog to release it.
        const dialogId = dialogEntryId(this.location.getState());
        if (dialogId !== undefined && dialogId !== dialogEntryId(this.router.lastSuccessfulNavigation()?.extras.state)) {
            await new Promise<void>(resolve => {
                const off = this.platformLocation.onPopState(() => {
                    off();
                    resolve();
                });
            });
        }
    }
}

function dialogEntryId(state: unknown): string | undefined {
    return getStringProperty(getRecordProperty(state, '__fdUiDialog'), 'id');
}
