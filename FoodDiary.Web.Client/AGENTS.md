# Frontend (Angular) Guidelines

## Scope

Rules for the SPA workspace in `FoodDiary.Web.Client/`.
For UI kit specific work, also apply: `projects/fd-ui-kit/AGENTS.md`.
For ESLint configuration, local rules and lint tests, also follow `eslint/AGENTS.md`.

## Structure

- App sources: `src/`
- Shared library: `projects/fd-ui-kit/`
- Guided tour engine: `projects/fd-tour/`
- Local browser tool infrastructure: `projects/fd-webmcp/`; app-specific tools remain in the consuming application.
- Admin app: `projects/fooddiary-admin/`

## Commands

- Install: `npm install`
- Build: `npm run build`
- Production build: `npm run build:prod`
- PWA production/staging builds must use the npm build scripts: they emit browser stats and finalize `ngsw.json` so only the startup graph and home landing are prefetched. Other versioned JavaScript loads on demand, with used files updated eagerly. Run `npm run test:performance-build` for the graph/manifest regression checks; a direct `ng build` retains the safe but larger prefetch fallback.
- These main-site build scripts also protect trusted HTML inline scripts and synchronize its PWA hashes. SSR requires the generated private script-hash manifest and per-response nonce. Use `npm run test:script-csp:browser` after a build for real Nginx/Chrome enforcement; direct `ng build` omits this production hardening. See `docs/frontend/SCRIPT_CSP.md` at repository root.
- Admin build: `npm run build:admin`
- Lint: `npm run lint`
- Dependency graph lint: `npm run lint:deps:strict`
- Stylelint: `npm run stylelint`
- Prettier: `npm run prettier`
- Tests: `npm run test`
- App tests: `npm run test:ci:app`
- UI kit tests: `npm run test:ci:ui-kit`
- Admin tests: `npm run test:ci:admin`
- Full frontend verification: `npm run verify`
- API SDK: `npm run sdk:update` after changes to selected user APIs; `npm run sdk:check:api` verifies the live contract and generated code. Scope is frozen in `api-sdk/scopes.json`; see `../docs/frontend/API_SDK.md`.
- Admin API client: `npm run sdk:admin:update` and `npm run sdk:admin:check:api`, with separate `api-sdk/admin.scopes.json` and `admin.openapi.json` inputs. Both generated outputs are checked by `npm run verify`.
- Telegram bot API client: `npm run sdk:bot:update` and `npm run sdk:bot:check:api`; its contract/templates and C# output live in `FoodDiary.Telegram.Bot/Api/`. All three client outputs are checked by `npm run verify`.
- Do not hand-edit `src/app/shared/api/sdk/generated/`. Use generated services/DTOs through feature API adapters; keep UI models, normalization and state outside generated code. Read concrete methods rather than loading the entire SDK into AI context.
- `npm run check:api-client-usage` rejects manual HTTP/native fetch entrypoints in both apps; it also runs through `lint`, `verify` and CI. Keep exceptions restricted to the reviewed transport method, verb and target shape. Do not exempt a whole API service or a feature folder.
- i18n check: `npm run check:i18n`
- SEO prerender check: `npm run check:seo-prerender`
- Public page Lighthouse: `npm run audit:lighthouse` (production build and repeated mobile/desktop audits of the prerender inventory). Quick collection: `npm run audit:lighthouse:smoke` after building. Budget/baseline commands and measurement limits: `../docs/frontend/PUBLIC_LIGHTHOUSE.md`. The reusable WebQuality CI automatically runs the four-route mobile/desktop smoke matrix with three cold samples per case, public browser checks in three engines and owned client/admin journeys; see `../docs/frontend/WEB_QUALITY.md`. Deterministic runner checks remain in `test:performance-build` and `verify`.
- Client smoke E2E: `npm run test:e2e:client:smoke`
- Admin smoke E2E: `npm run test:e2e:admin:smoke`
- Storybook: `npm run storybook`
- Storybook build: `npm run build:storybook`
- UI kit build: `npx ng build fd-ui-kit`
- Tour library build: `npm run build:tour`
- Tour library tests: `npm run test:ci:tour`
- WebMCP library build: `npm run build:webmcp`
- WebMCP library tests: `npm run test:ci:webmcp`

## TypeScript + Angular

- Strict typing, avoid `any` (use `unknown` when needed).
- Do not cast to `any`.
- Both application and test projects enable `noUncheckedIndexedAccess`. Handle a missing entry at the input boundary. Use tuples for known shapes or `requiredAt()` for an index guaranteed by the algorithm. Tests can use `requiredItem()` from `src/testing/required-item.ts` for required fixture values where project boundaries permit it.
- Use `export type` for type-only re-exports and type Promise rejection parameters as `unknown`.
- Use standalone components defaults (do not set `standalone: true` manually).
- Keep one component per TypeScript file with an adjacent template of the same basename. For example, `meal-detail.ts` uses `./meal-detail.html`. Use `styleUrl` for a single stylesheet and `styleUrls` for multiple stylesheets.
- Use the `fd` prefix for component and directive selectors, with kebab-case elements and camelCase attributes. Keep the existing `form[formRoot]` integration with Angular Signal Forms. Preserve the admin bootstrap selector in its index page.
- Match service and facade filenames to their classes. For example, `MealListFacade` belongs in `meal-list.facade.ts`, and a `*.facade.ts` file must declare its matching facade.
- Import the standalone pipes and directives each template uses. ESLint blocks `CommonModule` and the legacy `@angular/platform-browser-dynamic` platform in runtime code.
- Set `changeDetection: ChangeDetectionStrategy.OnPush` on components.
- Prefer signals and `computed()`, use `set`/`update`, avoid `mutate`.
- For time-dependent `computed()` values, read a signal. Use `CurrentLocalDayService.today()` for a local calendar day. A duration such as a report's age needs an elapsed-time clock. Direct `Date.now()` and `new Date()` reads and readonly snapshots of them do not invalidate a computed value.
- Use `computed()` for values derived from signals. Use a readonly field for a fixed value or a dialog's immutable input snapshot.
- Translate option labels reactively so a language change updates an open view. Avoid `TranslateService.instant()` in option list initializers. Localize accessible labels and use `alt=""` for decorative images.
- Keep translated labels reactive. Use a translation pipe in templates or derive the value from a language signal. The local lint rule rejects direct snapshots of `TranslateService.instant()` in signal state.
- Keep application class methods out of template bindings. Use `computed()` for reactive view data and pure pipes for transformations with explicit arguments. Preserve every changing dependency, including language, form state and clocks. Avoid wrapping a method in an arrow function to bypass lint.
- `local/no-template-method-call` resolves Angular declarations for adjacent templates. Signal reads (including inputs, models, queries and Signal Forms), event handlers and `@for` tracking expressions are valid. Keep the syntax-only `@angular-eslint/template/no-call-expression` off. Run `node scripts/verify-template-lint.mjs` when upgrading Angular or changing this check.
- Use native Angular signals for state; do not add NgRx Store/SignalStore or another state framework without an ADR.
- Keep root signal state limited to genuinely cross-feature app state with an explicit session/reset policy.
- Stateful feature facades must use `@Injectable()` and an explicit route/page/dialog/component provider; do not give them a root fallback.
- Keep transient presentation state in the component, shareable/reloadable state in the URL, and persistent browser state behind an SSR-safe storage service.
- Prefer `input()` / `output()` helpers instead of decorators.
- Use `inject()` instead of constructor injection where practical.
- Group injected dependencies at the start of the class, before inputs, signals and other instance members. If a field initializer also uses earlier state, extract the `inject()` call into a dependency field and keep the initializer after its prerequisites.
- Use `@Service()` for root singleton services. Keep `@Injectable()` for constructor DI, advanced provider configuration, and non-root scopes.
- Use `host` metadata instead of `@HostBinding` / `@HostListener`.
- Avoid legacy Angular lifecycle hooks in app code.
- Prefer `constructor`, `effect()`, `computed()`, `takeUntilDestroyed()`, signal `viewChild()/contentChild()`, and `afterNextRender()` for initialization and post-render work.
- Do not introduce `OnInit`, `OnChanges`, `OnDestroy`, `AfterViewInit`, `AfterViewChecked`, `AfterContentInit`, `AfterContentChecked`, or `DoCheck` in new code.
- Put `takeUntil()` and `takeUntilDestroyed()` after higher-order operators and error recovery so cancellation also detaches inner streams. Cleanup such as `finalize()` can follow them.
- Track draggable rows and Signal Forms controls by a stable ID or field reference. Keep `$index` for positional data without editable state.
- Use native template control flow: `@if`, `@for`, `@switch`.
- Give each `@switch` an explicit fallback. Prefer `@default never;` for exhaustive closed unions.
- Prefer class/style bindings over `ngClass`/`ngStyle`.
- Use lazy loading for feature routes.
- Use `NgOptimizedImage` for static images where applicable.
- Use Angular Signal Forms for form state and validation. Bind fields with `FormField` and use the existing `FormRoot`/`fd-ui-form` submission patterns.
- Do not import from Angular internals (`@angular/*/src`) or RxJS internals.
- Import RxJS operators from `rxjs`, not `rxjs/operators`.
- Keep writable subjects private and expose their observable views. Consume or return observables, and use `void` only when intentionally ignoring a result from an operation that already started.

## Frontend Boundaries

- App features live under `src/app/features/<feature>/` with concrete layers such as `api`, `models`, `components`, `dialogs`, `lib`, `pages`, `resolvers`, and `*.routes.ts`.
- Do not import route files from feature implementation code.
- Do not import feature roots directly; import a concrete layer.
- Shared models must not depend on API, UI, or feature-local code.
- Shared API code must not depend on UI or feature-local code.
- Shared UI under `src/app/components/shared` must remain feature-agnostic.
- Feature components/dialogs/lib/resolvers should not reach directly into another feature API unless the boundary is explicitly shared.
- Cross-feature integration must use a deliberately published `contracts/` surface. Action contracts expose narrow typed capabilities, with implementations bound under `src/app/composition/`; raw API clients and route pages are not public contracts.
- Compare Angular's numeric response statuses against `HTTP_STATUS` from `fd-api/http-status`. Keep conversions at boundaries where the input can actually have a different type.
- Run `npm run check:import-boundaries` when changing frontend dependency boundaries or ESLint scope configuration.
- Import UI primitives from `fd-ui-kit`; do not deep-link into `projects/fd-ui-kit/src/lib/**`.
- Avoid direct Angular Material/CDK overlay/layout imports in app/admin feature code when a UI kit or `ViewportService` abstraction exists.
- Guards belong to app route files or feature route files.
- Do not use browser globals (`window`, `document`, `navigator`, `localStorage`, `sessionStorage`) directly in runtime code. Inject `DOCUMENT`, use renderer abstractions, and guard browser-only work for SSR.

## SCSS

- Import shared variables as:
    - `@use 'variables' as variables;`
- Use `variables` only for Sass-only media query aliases:
    - `@media #{variables.$media-tablet}`
- Use CSS design tokens for runtime styling:
    - `var(--fd-space-card-group-gap)`
    - `var(--fd-radius-md)`
    - `var(--fd-text-body-size)`
- Follow `STYLE_GUIDE.md` before adding or changing component styles.
- Prefer existing `fd-ui-kit` components and global utility classes before adding new component-local SCSS.
- Use tokens for spacing, sizing, typography, radii, colors, backgrounds, borders, shadows, and effects whenever a matching token exists.
- Do not add fallback values to `var(--fd-...)` token reads; missing tokens should be fixed centrally.
- Do not hardcode non-zero `margin`, `padding`, or `gap` when a spacing token fits.
- Keep local hardcoded geometry only for one-off chart/SVG/canvas/hero/container math where a global token would reduce clarity.
- Do not use:
    - `@use 'variables' as *;`

## UI/UX

- For rendered UI verification, follow [fooddiary-browser-qa](../.agents/skills/fooddiary-browser-qa/SKILL.md). Chrome through Playwright is the default for interactive checks and full audits; preserve an explicitly requested browser or existing tab. This repository default applies alongside generic frontend plugin guidance. Determine built-in Browser availability from its tools, and do not recommend a separate Browser plugin merely because no `browser` skill is listed.
- Before creating or locally styling any control, search the public `fd-ui-kit` exports and `projects/fd-ui-kit/COMPONENTS.md` for an existing primitive or close composition. Extend the design-system component when the behavior is reusable; use a native/custom control only when the UI kit has no suitable contract, and document that exception in the change.
- Keep mobile header/card patterns consistent across list pages.
- For new and redesigned data-driven SPA pages, follow [Initial Page Loading](STYLE_GUIDE.md#initial-page-loading). Give cards and widgets an initial loading state, keep existing content visible on refresh and cover the transition in the client smoke suite.
- Respect existing design system components from `fd-ui-kit`.
- Meet WCAG AA and keep keyboard/focus behavior explicit.
- Icon-only `fd-ui-button` controls need an `ariaLabel` input or visible projected text.
- Associate native form controls with explicit `for`/`id` labels; do not wrap controls in labels.
- Keep every template at or below a cyclomatic complexity of five. Extract a focused view or move derived state into a computed signal when a template needs too many branches.
- In Vitest, assert the type of an element returned by an optional DOM query. `.not.toBeNull()` also accepts `undefined`. Require the target before an action that should have no effect, and check the collection size before asserting `.every()`. Wait for the actual operation, Angular stability or a specific assertion instead of sleeping for a fixed interval.

## Localization

- Update both locale files for UI copy changes:
    - `assets/i18n/en/*.json`
    - `assets/i18n/ru/*.json`
- Verify Cyrillic output after edits.

## Git Hooks

- Never bypass `pre-commit` or `pre-push` with `--no-verify`.
- Pre-push checks outgoing whitespace and affected Wiki page contracts and source-review receipts in an isolated committed checkout. Index generation, application builds, frontend formatting (`npm run check:format:ci`), linters and behavior tests remain in CI; use focused checks during development.
- On a hook failure, fix the reported whitespace or Wiki error, then rerun the original command. Wiki logs remain under `.artifacts/llm-wiki/process-batches/`; full verification diagnostics belong to CI, and older hook step logs remain under `.git/hook-logs/`.
