import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDialogService, FdUiIconComponent } from 'fd-ui-kit';
import { firstValueFrom, map } from 'rxjs';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { AuthService } from '../../../../services/auth.service';
import { isRecord } from '../../../../shared/lib/unknown-value.utils';
import { recipeCategoryKey } from '../../../../shared/models/recipe-category';
import { entityId, type RecipeCommentId } from '../../../../shared/models/semantics/entity-id';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { RecipeCommentsDialogService } from '../../../explore/contracts/recipe-comments-dialog.service';
import { RecipeReportDialogService } from '../../../explore/contracts/recipe-report-dialog.service';
import { PublicAuthDialogService } from '../../../public/contracts/auth-dialog';
import { ShoppingListAddFacade } from '../../../shopping-lists/contracts/shopping-list-add';
import { PublicRecipeGalleryComponent } from '../../components/public-gallery/public-gallery';
import { PublicIngredientsComponent } from '../../components/public-ingredients/public-ingredients';
import { PublicRecipeNavigationComponent } from '../../components/public-navigation/public-navigation';
import { PublicNutritionComponent } from '../../components/public-nutrition/public-nutrition';
import { PublicStepsComponent } from '../../components/public-steps/public-steps';
import { recipeImages } from '../../lib/public-recipe.utils';
import { PublicRecipesFacade } from '../../lib/public-recipes.facade';
import { recipeIllustration } from '../../lib/recipe-illustration';
import { RecipePortionDialogService } from '../../lib/recipe-portion-dialog.service';
import type { PublicRecipe } from '../../models/public-recipe.data';
import type { PublicRecipePageData } from '../../resolvers/public-recipe.resolver';

type RecipeAction = { recipe: PublicRecipe; kind: 'save' | 'diary' | 'report' | 'comments' };

@Component({
    selector: 'fd-public-recipe-detail',
    imports: [
        PageBodyComponent,
        PublicNutritionComponent,
        PublicIngredientsComponent,
        PublicStepsComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        PublicRecipeGalleryComponent,
        PublicRecipeNavigationComponent,
    ],
    templateUrl: './public-detail.html',
    styleUrl: './public-detail.scss',
    providers: [PublicRecipesFacade, ShoppingListAddFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeDetailComponent {
    protected readonly shopping = inject(ShoppingListAddFacade);
    private readonly location = inject(Location);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly facade = inject(PublicRecipesFacade);
    private readonly portionDialog = inject(RecipePortionDialogService);
    private readonly auth = inject(AuthService);
    private readonly authDialog = inject(PublicAuthDialogService);
    private readonly reportDialog = inject(RecipeReportDialogService);
    private readonly commentsDialog = inject(RecipeCommentsDialogService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly browser = inject(BrowserWindowService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly addedAmounts = computed(
        () =>
            this.recipe()
                ?.steps.flatMap(step => step.ingredients)
                .map((_, index) => this.shopping.addedAmount(index)) ?? [],
    );
    private qrDialogActive = false;
    private closeQrDialog?: () => void;
    private readonly activeAction = signal<RecipeAction | null>(null);
    protected readonly seo = input.required<PublicRecipePageData>();
    protected readonly section = input<string>();
    protected readonly commentId = input<string>();
    protected readonly guest = computed(() => !this.auth.isAuthenticated());
    protected readonly recipe = computed(() => this.seo().recipe);
    protected readonly recipeDetail = computed(() => {
        const recipe = this.recipe();
        return recipe === null
            ? null
            : {
                  recipe,
                  images: recipeImages(recipe),
                  illustration: recipeIllustration(recipe.category, recipe.id),
                  categoryKey: recipeCategoryKey(recipe.category),
                  path: this.router.url.replace(/#.*$/u, ''),
              };
    });
    protected readonly saved = signal(false);
    protected readonly busy = computed(() => this.activeAction()?.recipe === this.recipe());
    protected readonly servings = signal(1);
    protected readonly actionMessage = signal<string | null>(null);
    protected readonly shareUrl = signal<string | null>(null);
    protected readonly totalTime = computed(() => {
        const recipe = this.recipe();
        if (recipe === null || (recipe.prepTime === null && recipe.cookTime === null)) {
            return null;
        }
        return (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
    });
    protected readonly recipeLanguageKey = computed(() =>
        this.recipe()?.language === 'ru' ? 'PUBLIC_RECIPES.CATALOG_UI.ORIGINAL_RU' : 'PUBLIC_RECIPES.CATALOG_UI.ORIGINAL_EN',
    );
    protected readonly saveLabelKey = computed(() => (this.saved() ? 'PUBLIC_RECIPES.SAVED' : 'PUBLIC_RECIPES.SAVE'));
    protected readonly unavailableTitleKey = computed(() =>
        this.seo().error === 'error' ? 'PUBLIC_RECIPES.ERROR' : 'PUBLIC_RECIPES.NOT_FOUND',
    );
    protected readonly showTimeSeparator = computed(() => {
        const recipe = this.recipe();
        return recipe?.prepTime !== null && recipe?.cookTime !== null;
    });
    protected readonly actionMessageKey = computed(() => this.actionMessage() ?? '');
    private readonly language = toSignal(this.translate.onLangChange.pipe(map(event => event.lang)), {
        initialValue: this.translate.getCurrentLang() ?? 'en',
    });
    protected readonly servingsKey = computed(
        () => `PUBLIC_RECIPE_UNITS.SERVINGS_${new Intl.PluralRules(this.language()).select(this.servings()).toUpperCase()}`,
    );
    private readonly favoriteStatus = rxResource({
        params: () => {
            const recipe = this.recipe();
            return recipe !== null && this.auth.isAuthenticated() ? { id: entityId<'recipe'>(recipe.id) } : undefined;
        },
        stream: ({ params }) => this.facade.isFavorite(params.id),
    });

    public constructor() {
        effect(() => {
            const recipe = this.recipe();
            if (recipe !== null && this.section() === 'comments' && !this.guest()) {
                const commentId = this.commentId();
                untracked(() => {
                    void this.openLinkedDiscussionAsync(recipe.id, commentId);
                });
            }
        });
        effect(onCleanup => {
            const recipe = this.recipe();
            this.servings.set(recipe?.servings ?? 1);
            this.shareUrl.set(null);
            this.shopping.setScope(recipe === null ? '' : `${recipe.id}:${recipe.servingRevision ?? ''}`, recipe?.name ?? '');
            onCleanup(() => {
                this.closeQrDialog?.();
            });
        });
        effect(() => {
            this.recipe();
            this.auth.isAuthenticated();
            this.saved.set(false);
            this.actionMessage.set(null);
        });
        effect(() => {
            if (this.favoriteStatus.hasValue()) {
                const saved = this.favoriteStatus.value();
                this.saved.update(current => current || saved);
            } else if (this.favoriteStatus.error() !== undefined) {
                this.actionMessage.set('PUBLIC_RECIPES.ACTION_ERROR');
            }
        });
    }

    private async openLinkedDiscussionAsync(recipeId: string, commentId: string | undefined): Promise<void> {
        const consumed = await this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { section: null, commentId: null },
            queryParamsHandling: 'merge',
            preserveFragment: true,
            replaceUrl: true,
        });
        if (consumed && !this.destroyRef.destroyed && !this.guest() && this.recipe()?.id === recipeId) {
            const pinned =
                typeof commentId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(commentId)
                    ? entityId<'recipe-comment'>(commentId.toLowerCase())
                    : undefined;
            await this.actAsync('comments', pinned);
        }
    }

    protected async backToCatalogAsync(): Promise<void> {
        const catalog = this.guest() && this.language() === 'ru' ? '/ru/explore' : '/explore';
        const state = this.location.getState();
        if (this.guest() && isRecord(state) && isRecord(state['catalogQuery'])) {
            const queryParams = { ...state['catalogQuery'] };
            const locale = state['catalogLocale'];
            if ((locale === 'ru' || locale === 'en') && locale !== this.language() && queryParams['language'] === undefined) {
                queryParams['language'] = locale;
            }
            await this.router.navigate([catalog], { queryParams });
            return;
        }
        await this.router.navigate([catalog], { queryParamsHandling: 'preserve' });
    }

    protected async actAsync(kind: RecipeAction['kind'], pinnedCommentId?: RecipeCommentId): Promise<void> {
        const recipe = this.recipe();
        if (recipe === null || this.busy()) {
            return;
        }
        const action = { recipe, kind };
        this.activeAction.set(action);
        try {
            if (!this.auth.isAuthenticated() && !(await this.authenticateForActionAsync(action))) {
                return;
            }
            this.actionMessage.set(null);
            if (kind === 'save') {
                await this.facade.saveAsync(recipe);
                this.publishActionResult(action, 'saved');
            } else if (kind === 'diary') {
                await this.choosePortionAsync(action);
            } else {
                await this.openCommunityDialogAsync(action, pinnedCommentId);
            }
        } catch {
            if (this.isCurrentAction(action)) {
                this.actionMessage.set('PUBLIC_RECIPES.ACTION_ERROR');
            }
        } finally {
            if (this.activeAction() === action) {
                this.activeAction.set(null);
            }
        }
    }

    private async openCommunityDialogAsync(action: RecipeAction, pinnedCommentId?: RecipeCommentId): Promise<void> {
        const recipeId = entityId<'recipe'>(action.recipe.id);
        const isCurrent = (): boolean => this.isCurrentAction(action);
        if (action.kind === 'comments') {
            await this.commentsDialog.openAsync(recipeId, this.destroyRef, isCurrent, pinnedCommentId);
        } else {
            await this.reportDialog.openAsync(recipeId, this.destroyRef, isCurrent);
        }
    }

    private async authenticateForActionAsync(action: RecipeAction): Promise<boolean> {
        const dialog = await this.authDialog.openAsync({ mode: 'login', returnUrl: this.router.url, destroyRef: this.destroyRef });
        if (dialog !== null) {
            await firstValueFrom(dialog.afterClosed(), { defaultValue: undefined });
        }
        return this.isCurrentAction(action) && this.auth.isAuthenticated();
    }

    private async choosePortionAsync(action: RecipeAction): Promise<void> {
        const { recipe } = action;
        const added = await this.portionDialog.openAsync(recipe.id, {
            recommendedServings: this.recommendedServings(recipe),
            expectedRevision: recipe.servingRevision,
            isCurrent: () => this.isCurrentAction(action),
        });
        if (added) {
            this.publishActionResult(action, 'added');
        }
    }

    private recommendedServings(recipe: PublicRecipe): number | undefined {
        const hint = this.router.lastSuccessfulNavigation()?.extras.info;
        if (!isRecord(hint) || hint['recipeId'] !== recipe.id || hint['servingRevision'] !== recipe.servingRevision) {
            return undefined;
        }
        const portions = hint['recommendedPortions'];
        return typeof portions === 'number' && Number.isFinite(portions) && portions > 0 ? portions : undefined;
    }

    private publishActionResult(action: RecipeAction, result: 'saved' | 'added'): void {
        if (!this.isCurrentAction(action)) {
            return;
        }
        if (result === 'saved') {
            this.saved.set(true);
        }
        this.actionMessage.set(result === 'saved' ? 'PUBLIC_RECIPES.SAVED' : 'PUBLIC_RECIPES.ADDED');
    }

    private isCurrentAction(action: RecipeAction): boolean {
        return this.activeAction() === action && this.isCurrentRecipe(action.recipe);
    }

    private isCurrentRecipe(recipe: PublicRecipe): boolean {
        // The snapshot advances before the bound input updates on a reused route.
        return !this.destroyRef.destroyed && this.recipe() === recipe && this.route.snapshot.data['seo'] === this.seo();
    }

    protected async shareAsync(): Promise<void> {
        const recipe = this.recipe();
        if (recipe === null) {
            return;
        }
        const url = this.publicRecipeUrl(recipe);
        if (url === undefined) {
            return;
        }
        try {
            await this.browser.copyTextAsync(url);
            if (this.isCurrentRecipe(recipe)) {
                this.actionMessage.set('PUBLIC_RECIPES.COPIED');
            }
        } catch {
            if (this.isCurrentRecipe(recipe)) {
                this.shareUrl.set(url);
            }
        }
    }

    protected async showQrCodeAsync(): Promise<void> {
        const recipe = this.recipe();
        if (recipe === null || this.qrDialogActive) {
            return;
        }
        const url = this.publicRecipeUrl(recipe);
        if (url === undefined) {
            return;
        }

        this.qrDialogActive = true;
        try {
            const { PublicRecipeQrDialogComponent } = await import('../../dialogs/public-recipe-qr-dialog/public-recipe-qr-dialog');
            if (!this.isCurrentRecipe(recipe)) {
                return;
            }
            const dialog = this.dialogs.open(PublicRecipeQrDialogComponent, { size: 'sm', data: { url } });
            this.closeQrDialog = (): void => {
                dialog.close();
            };
            await firstValueFrom(dialog.afterClosed(), { defaultValue: undefined });
        } catch {
            if (this.isCurrentRecipe(recipe)) {
                this.actionMessage.set('PUBLIC_RECIPES.ACTION_ERROR');
            }
        } finally {
            this.closeQrDialog = undefined;
            this.qrDialogActive = false;
        }
    }

    private publicRecipeUrl(recipe: PublicRecipe): string | undefined {
        const origin = this.browser.getOrigin();
        return origin === undefined ? undefined : `${origin}/explore/${recipe.id}`;
    }

    protected retry(): void {
        void this.router.navigateByUrl(this.router.url, { onSameUrlNavigation: 'reload' });
    }
}
