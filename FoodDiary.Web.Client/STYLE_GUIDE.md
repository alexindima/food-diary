# Frontend Style Governance

This guide defines how frontend styles should be added and reviewed. The goal is to keep component styles small, predictable, and centrally controlled through the design system.

## Core Rule

Use the most shared styling layer that fits the problem.

1. Use an existing `fd-ui-kit` component when the UI behavior already exists.
2. Use global utility classes for common layout, text, surface, effect, and state patterns.
3. Use CSS design tokens for values that represent spacing, sizing, typography, radius, color, borders, shadows, or effects.
4. Add component SCSS only for local structure, component-specific layout, and one-off geometry that should not become a system rule.

## Design Tokens

Design tokens live in `src/styles/design-tokens.scss` and are exposed as CSS custom properties.

Use tokens for:

- spacing: `var(--fd-space-card-group-gap)`, `var(--fd-space-card-content-gap)`;
- sizes: `var(--fd-size-control-compact)`, `var(--fd-size-icon-lg)`;
- typography: `var(--fd-text-body-sm-size)`, `var(--fd-text-section-title-weight)`;
- radii: `var(--fd-radius-md)`, `var(--fd-radius-pill)`;
- colors and backgrounds: `var(--fd-color-text-muted)`, `var(--fd-bg-surface-raised)`;
- borders: `var(--fd-border-muted)`, `var(--fd-border-width-strong)`;
- shadows and effects: `var(--fd-shadow-lg)`, `var(--fd-transform-control-hover)`.

Do not add fallback values to design token reads:

```scss
/* Good */
gap: var(--fd-space-card-content-gap);

/* Avoid */
gap: var(--fd-space-card-content-gap, 16px);
```

Fallbacks hide missing token bugs. If a token is required, define it centrally.

Choose spacing by its purpose. Use the same shared tokens and gap utilities in Storybook examples as in the app. Keep the underlying spacing scale in the token definitions. When a story needs room to demonstrate overlay placement or a specific distance from a viewport edge, keep that geometry in the story wrapper.

### Shared geometry

Use the same token for a visible element and the space reserved for it. For example, the diary track and its loading height both use `--fd-size-progress-height-md`. Derive header translations from half the corresponding button padding. Keep the chart axis measurement and its labels on the same section gap, including when a page overrides that gap.

Use `--fd-size-marker-sm`, `--fd-size-marker-md` and `--fd-size-marker-lg` for 4, 8 and 12 px data markers. Derive a timeline marker's radius from its diameter. The calendar and its prediction legend share `--fd-bg-calendar-hatch` and supply their own foreground color. Bar and line charts share the reference label layout in `chart/_reference-label.scss`. Use the tight card gap for clearance above and below a reference line.

Keep plot coordinates, viewport bounds, focus offsets and animation distances local when their geometry is independent of card density. Stylelint checks shared geometry separately in components that also contain these calculations.

## Utility Classes

Use utility classes when the same styling intent appears across components. Utilities are preferred for reusable composition and should keep component SCSS focused on component-specific structure.

Good utility candidates:

- repeated typography treatments;
- repeated surfaces and cards;
- common flex/grid alignment;
- common spacing stacks;
- common borders, shadows, and effects;
- state styling such as muted text, empty-state layout, or visually hidden text.

Avoid utility classes for:

- a layout that only exists inside one component;
- chart, SVG, canvas, image cropper, or hero artwork geometry;
- values that depend on data visualization math;
- styles that are clearer as a UI kit component API.

## Component SCSS

Component SCSS may define:

- host display and local grid/flex structure;
- responsive behavior with shared media aliases;
- local CSS variables that describe component-only geometry;
- selectors needed for component internals.

Component SCSS should not define:

- raw colors when an `--fd-color-*` or `--fd-bg-*` token exists;
- repeated pixel spacing, gaps, or padding;
- repeated control/icon sizes;
- repeated radii, shadows, borders, or transforms;
- `var(--fd-..., fallback)` token reads.

## Variables SCSS

`src/styles/variables.scss` is for Sass-only compile-time helpers, especially media query aliases.

Use it like this:

```scss
@use 'variables' as variables;

@media #{variables.$media-tablet} {
    /* responsive rules */
}
```

Do not use `variables.scss` as a runtime token source. Runtime styling should use CSS tokens.

## When To Add A New Token

Add a token when a value is:

- repeated in multiple components;
- part of a reusable UI primitive;
- affected by classic/modern density, theme, typography, or layout decisions;
- needed to keep component overrides consistent.

Do not add a token when a value is:

- local chart or SVG geometry;
- a one-off hero/landing illustration dimension;
- a container width that only belongs to one page;
- a data visualization stroke, radius, or coordinate;
- a browser reset value such as `0`, `100%`, `auto`, `1fr`, or `1em`.

## Reduced Motion

Keep a usable, visible static state outside media queries. Enable animations,
geometry transitions (including SVG paths and stroke lengths), and smooth
scrolling inside `@media (prefers-reduced-motion: no-preference)`. Do not leave
the static state at `opacity: 0` or at an animation's initial transform.
Color, opacity and shadow transitions may remain outside the query.

`food-diary/reduced-motion` enforces this opt-in policy through Stylelint. It
checks each declaration and its enclosing media conditions, including nested
SCSS, rather than looking for a query elsewhere in the file. A reviewed
nonvisual exception must have a narrowly scoped disable comment with a reason;
the input autofill `animationstart` signal is such an exception. Do not globally
disable animation events or shorten every animation to a tiny duration.

For TypeScript scrolling, reuse `scrollElementIntoView` or select `instant` when
the reduced-motion query matches. `local/no-unconditional-smooth-scroll` checks
literal scrolling options, aliases and spreads; a boolean named `reducedMotion`
alone is not a guard. This is a static check, not whole-program data-flow proof.

Run `npm run test:motion` for lint-rule fixtures and Chrome browser regressions.
The browser suite compiles actual SCSS with Angular style encapsulation and
checks both preferences, live preference changes, SVG updates, status messages,
static dialog visibility and the nonvisual autofill event. It tests CSS contracts
without a backend; it does not replace full application journey tests.

## Review Checklist

Before merging frontend style changes:

- No raw hex/rgb colors outside token definitions.
- No hardcoded non-zero `margin`, `padding`, or `gap` when a spacing token fits.
- No fallback values in `var(--fd-...)` reads.
- Repeated sizes use `--fd-size-*` tokens.
- Repeated radii use `--fd-radius-*` tokens.
- Repeated shadows/effects use `--fd-shadow-*` or effect tokens.
- Component SCSS stays local and does not recreate UI kit primitives.
- For data-driven SPA pages, check [initial loading](#initial-page-loading) against the loaded layout on desktop and mobile.
- Storybook docs/examples are updated when a shared pattern or token group changes.

## Useful Audit Commands

```bash
rg -n -g "*.scss" -g "*.css" "#[0-9a-fA-F]{3,8}|rgba?\(" FoodDiary.Web.Client
rg -n --pcre2 -g "*.scss" -g "*.css" "var\(--fd-[\w-]+\s*," FoodDiary.Web.Client
rg -n --pcre2 -g "*.scss" -g "*.css" "(?:margin|padding|gap):\s*(?:-?[1-9]|0?\.\d)" FoodDiary.Web.Client
```

Filter out `design-tokens.scss`, `variables.scss`, `dist`, and `node_modules` when reviewing results.

## Page Card Spacing

Put `fdPageContainer` on the page root. It supplies the column layout, width, gutters,
header gap, bottom padding and responsive card density. Project `fd-page-header` and
`fd-page-body` as direct children. Keep the same container while loading and after
data arrives. Use `[fullHeight]="false"` for lists that need their natural height.

Keep feature classes for local content such as charts and grid breakpoints. Leave
`fd-compact-cards`, `fd-stack`, `fd-gap-*` and inline layout styles off the container.
Use gap utilities on nested groups. The wide recipe editor and the guest catalog
have explicit layout overrides in their own styles.

The page container owns the gap between the page header and the first content,
the space between sections and the bottom padding after the last content.
`--fd-page-header-gap` and `--fd-layout-page-section-spacing` follow
`--fd-space-page-card-gap`. Do not repeat these spaces with header
margins, content top/bottom padding, or navigation-height compensation. Hide empty
wrappers so they do not consume a flex/grid gap. Custom page headers follow the
same token. On short pages, unused viewport height is separate from content padding.

Use `--fd-space-page-card-gap` or `fd-gap-page-card` for horizontal and vertical gaps between peer cards on every page, including catalog grids and profile sections. It follows the selected UI density: 16–24px in classic and 12–16px in modern. Dashboard gap tokens and the default page-body gap alias this shared value. Keep `--fd-space-card-content-gap` for content inside cards and `--fd-space-page-section-gap` for deliberately separate page sections.

### Page styles and shared controls

Client and admin pages inherit the theme's spacing, typography, radii and surfaces.
Set layout properties on the feature element that needs them. Apply an illustration
to its own background so nested cards keep the theme surface. For an edge-to-edge
auth banner, use `density="flush"` on its card. For a long mobile heading, use
`compactTitle` on `fd-page-header`. Use `fullWidth` for actions that fill a column.

Prefer a shared button appearance for repeated states. The `button-layout` mixins
handle a responsive icon group at a page's chosen breakpoint. Keep an accessible
name on every action when hiding its label. Limit local button tokens to documented
hooks on the relevant control. ESLint checks template bindings and Stylelint
checks page styles in both applications.

### Profile cards

Use the default theme card insets for the profile cover, metrics and settings. Let the cover illustration extend to the border by zeroing the outer profile density padding and applying `--fd-space-card-padding-y` and `--fd-space-card-padding-x` once on the illustrated surface. Keep both the profile stack and the settings grid on `fd-gap-page-card`.

Keep the measurement name and its trailing chevron inside the same history link. Give the separate goal button and history link at least 40px of height when stacked. Keep their targets in normal flow and check both edges of the shared boundary. The overview and editor share a grid track so switching modes preserves the card height.

### Phone cards

Below 768px, cards in the signed-in app inherit their inner spacing from the viewport. `fdPageContainer` activates the compact page grid automatically. Reserve an explicit `fd-compact-cards` class for standalone surfaces outside that container. At 768px and above the standard spacing for each style applies. Palette and pointer type are independent of the layout breakpoint.

| Space                                        | Modern | Classic | Token                                 |
| -------------------------------------------- | ------ | ------- | ------------------------------------- |
| Authenticated page sides                     | 8px    | 8px     | `--fd-layout-page-horizontal-padding` |
| Dashboard meal entry to visible button edges | 6px    | 8px     | `--fd-space-card-inset-x`             |
| Day summary nutrient panel sides             | 6px    | 8px     | `--fd-space-card-inset-x`             |
| Nutrition trend button sides                 | 8px    | 8px     | `--fd-space-card-item-gap`            |
| Card sides                                   | 6px    | 8px     | `--fd-space-card-padding-x`           |
| Card top and bottom                          | 6px    | 8px     | `--fd-space-card-padding-y`           |
| Between cards                                | 8px    | 10px    | `--fd-space-page-card-gap`            |
| Heading to content                           | 4px    | 6px     | `--fd-space-card-heading-gap`         |
| Top above a full-height action row           | 2px    | 4px     | `--fd-space-card-action-top`          |
| Bottom below a 36px surface in a 44px target | 2px    | 4px     | `--fd-space-card-action-bottom`       |

Set the phone inset once per style with `--fd-space-phone-card-inset`. The card axes, nested nutrient panels and meal entry share it. Keep `--fd-space-phone-page-card-gap` independent so tighter content preserves the spacing between cards. Measure from the inside edge of the border to the visible control. If the bottom action has a transparent touch area, subtract its lower half from the inset and keep the full hit target.

Below 768px the authenticated app viewport sets the shared page gutter for all pages, including those outside `fd-compact-cards`. Use it once in the page header and body. In stacked dashboard meal entry, `--fd-space-card-action-xxs-bottom` accounts for the space below the centered 28px surface inside the 40px target.

Let the card own its insets. For a heading with a full-height action use `--fd-card-padding-top: var(--fd-space-card-action-top)` on `fd-ui-card`. Center the title beside the action. Use a single gap at each divider. Avoid stacking wrapper padding, default paragraph margins and a row minimum height. Let short empty states fit their content, reserving a chart height only where a chart needs it. Use the same tokens for skeletons.

### Card headers and widget surfaces

Use `fd-ui-card` for standard cards. Choose `layout="stack"` for natural height and top-aligned content. The default `fill` layout retains the full-height column and distributed content. Use `density` to choose the gaps. Compact and relaxed cards use the same gap between sections and inside the body, including with the default appearance. Appearance, surface and tone control decoration and must not override density.

Use `density="flush"` when the content supplies its own insets, including illustrated covers and edge-to-edge tables. This removes both the frame padding and the content gap at every width. Keep any required internal separation on the content using `--fd-space-card-content-gap`. Use `layout="stack"` for natural height, including conditional layouts such as a single task. ESLint and Stylelint flag paired profile padding resets and paired automatic card and content heights.

Use `surface="widget"` for a stronger border and shadow. When a native root must preserve its semantics or its own grid, apply `fdUiCardSurface` or `fdUiCardSurface="widget"` to that element. This directive adds no layout or padding. Do not combine it with `fd-ui-card`. A card already uses this directive internally. Share responsive SCSS surfaces through `card-surface.surface` where the surface only appears at a container breakpoint.

Use the same surface variant for the skeleton and the loaded card in both applications. Keep a loading frame transparent. For a conditional surface, such as a row that becomes a standalone card, include the shared mixin only in the card state. Preserve native list, form and button semantics. Keep illustrations, status accents and focus feedback local. ESLint reserves surface classes for the directive and rejects competing inline finishes. Stylelint checks for copied shells, including flat cards and decorated widgets.

Use static `fdUiCardSlot="header"` and `fdUiCardSlot="footer"` on direct children to place them outside the body. For example, combine `<header fdUiCardSlot="header" fdUiCardHeader="actions">` with `<footer fdUiCardSlot="footer" fdUiCardFooter="end" fdUiCardDivider>`. A custom header replaces the built-in title, meta and actions. Existing rows with only `fdUiCardHeader` or `fdUiCardFooter` remain part of the body.

The built-in `title`, `meta` and `fdUiCardActions` slot cover simple cases. For custom content, place `fdUiCardHeader` on the existing row and `fdUiCardTitle` on the native heading. Use `fdUiCardTitle="icon"` to align the icon and text with the shared item gap. Use `fd-ui-card-heading` for a title with optional icon, description and help. Set its `headingLevel` to match the document outline. Keep interactive controls outside the title.

The default header places actions at the opposite edge. Use `start` to group items at the start. For compact phone cards use `fdUiCardHeader="actions"` for a title and trailing action, or `inline` for adjacent help. Both modes raise the visible content by 6px while keeping the 44px target inside the card. Use `stacked` for the two-line trend header. Keep the same layout on the loading placeholder. The directive owns row alignment and phone offsets. Verify text, icons and action bounds in both styles.

Use `fdUiCardFooter` on the existing action row inside a card. The default wraps actions with the theme's card item gap. Use `end`, `between`, or `stack` for alignment, `status` to keep an action beside wrapping status text, and `equal` for two equal columns. Apply the same layout to placeholders. Add `fdUiCardDivider` for a separated bottom row. Keep dialog actions on `fd-ui-actions`.

Use `cardAction="outline"` for an initial action, `tinted` for a repeat action, and `primary` or `secondary` for paired actions with `fullWidth`. The preset owns size, appearance, variant and fill. Keep event handlers, disabled reasons, accessible labels and navigation on the control. Verify the visible surface and the native hit area separately. ESLint checks template combinations and Stylelint guards the footer layout and tinted palette.

On the dashboard from 768px, apply `mixins.widget-heading-inset` to the padded surface that owns the header. Pass the control height token (compact by default) or `null` for a plain heading. This aligns the title and controls within the first 44px of the card and keeps scrollable editors inside their bounds. Use `mixins.widget-heading-row` where a placeholder or hidden action needs to reserve the touch target height. Share the inset across the preview, editor and loading states. Keep horizontal and bottom padding on the standard card tokens.

When a chart or a multi-panel widget needs its own root, apply `@include mixins.widget-surface;` for the shared strong border, radius, card background and shadow. Keep layout and insets separate. Preserve distinct surfaces such as the daily tip gradient.

For a quieter secondary action, use `appearance="compact-action"` on a solid secondary `fd-ui-button`. Its visible surface starts at 28px and the default target is 44px high. In the two-row phone layout of dashboard meal entry, the manual and history actions use 40px targets with 0.8rem labels. The camera and microphone retain 44px touch targets. Keep the whole button in normal flow, including its focus outline. Avoid overlapping hit areas and invisible extensions over adjacent rows.

For dashboard cards with no records or an incomplete profile, use `fd-ui-empty-state appearance="card"` inside the existing card. Supply the translated message, an optional title and artwork via `fdUiEmptyIllustration`. Put the setup button in `fdUiEmptyAction` with `cardAction="outline"`. Use `inlineAction` to place the action beside the hint in wide containers. Keep any action shared with the populated view in the same footer without a divider in the empty view. Preserve configured goals before the first measurement. On phones the 36px surface sits inside a 44px touch target.

A resolved empty result may offer setup or a first entry. During initial loading, reserve the real layout without an interactive action. Use `fdUiEmptyPlaceholder` over the translated copy so wrapping determines its height. When refreshing the same day, keep the last result and show the dashboard's existing progress indicator once. Hide stale values on a different day.

Use a link for History when it opens a dedicated page. Keep the selected day in the URL and restore the dashboard position on Back. Keep drafts out of URLs and browser history.

Check both styles at 320px, a typical phone width, 767px and 768px. Include Russian and English labels, empty and populated cards, and a touch pointer. Measure the native control, check taps at its edges, and verify that neighboring controls receive their own taps.

### Dashboard card edges

Use `--fd-space-dashboard-card-inset` as the source for the dashboard body, including alternate states and loading placeholders. Set the desktop value in each theme's `dashboard-card-inset` entry (currently 12px in both). Below 768px the body uses `--fd-space-phone-card-inset` (Modern 6px, Classic 8px).

- Let `fd-ui-card` inherit the page values. Custom card surfaces use `--fd-space-card-padding-y` and `--fd-space-card-padding-x`. Keep the same edges in narrow columns. The landing page and other routes retain their own density.
- Apply the inset once per edge. Keep the timeline's row allowance and the compensation for transparent touch targets. Scope those calculations to the same element as their input variables.
- Check both themes across 767px and 768px. Override the dashboard inset temporarily in the browser to catch local padding overrides in cards, editors and skeletons.

### Shared spacing inside cards

Use the existing card tokens before defining a new role. Cards share the same spacing scale in both styles. Use the themed header and content gaps when a section should follow the density of its parent.

- Choose `--fd-space-card-tight-gap`, `--fd-space-card-inline-gap`, `--fd-space-card-action-gap` and `--fd-space-card-item-gap` for small details, neighboring labels, related actions and the space between an icon and its title.
- Use `--fd-space-card-section-gap` where a stable interval separates groups. Use `--fd-space-card-compact-gap` for intervals that shrink on phones. Compose two gaps with addition or subtraction when an adjacent control already contributes part of an inset.
- Use `--fd-space-card-group-gap` for the medium interval between groups that scales with the viewport in both themes. Keep the card edges on `--fd-space-card-padding-x` and `--fd-space-card-padding-y`.
- Use the matching `--fd-space-card-action-*-bottom` for a centered surface inside a larger touch target. Keep calculations in `fd-card-action-insets` alongside the variables they depend on.
- Keep geometry specific to an illustration, plot or timer with the component. Share the layout with its loading placeholder. Reserve global theme tokens for reusable roles.
- Stylelint checks margins, padding, gaps and control overrides in shared widget frames and headers and in the meal composer, meal timeline, setup, summary, nutrition trend, fasting, cycle, measurement, energy expenditure, daily advice and hydration cards. It accepts common card tokens and explicitly scoped geometry variables. Avoid primitive gap utilities in templates and component host classes. Check both accepted and rejected declarations when adding another card.

### Dashboard daily advice

Use `--fd-space-card-item-gap` between each icon and its label, `--fd-line-height-base` for the advice and `--fd-space-card-padding-y` on both sides of the category divider. Let the text determine the height. Keep the title and bulb visible on first load and reserve three text lines and a category row. Keep the current advice visible during refresh.

### Dashboard energy expenditure

Render placeholders inside the energy card. An undefined insight is pending, a resolved null offers setup. Use the profile only to predict the initial layout. The setup view follows its content and moves its action inline at 38rem of available card width from the tablet breakpoint. Match the populated height across the estimate, details and calorie goal panels. Check the narrow desktop column as well as the phone breakpoint. Keep tick and marker coordinates local to the energy ruler. Use card spacing for its labels, controls and footer. On phones reserve 44px targets for actions and keep the calorie difference badge compact.

### Dashboard weight and waist

Share the overview height and first-measurement layout with the loading template in `_measurement-layout.scss`. Let translated hints wrap on small screens. Keep the overview in the grid while adding or editing a measurement. Use equal header heights for History and Close, and 36px action surfaces inside 44px targets on phones. Check the first measurement, a single recent point and the 30-day chart in both styles.

### Dashboard cycle

The first dashboard response determines whether cycle tracking is configured. Use the compact setup layout and localized copy to size the initial placeholder. Share the illustration, text spacing and action inset through `_cycle-layout.scss`. Keep the overview in the grid while editing so the card retains its height. Align both headers with `fdUiCardHeader="actions"`. On phones, use 36px button surfaces inside 44px targets. The initial quick check should fit without scrolling. Keep scrolling available for longer notes and larger text.

### Meal entry spacing

Use `--fd-space-card-inset-x` and `--fd-space-card-inset-y` on phones and `--fd-space-dashboard-card-inset` on desktop for the row edges and divider. Use the same action gap for the camera, microphone and their combined width.

- Keep the stacked layout in one mixin. The row gap separates the capture controls from the divider. The manual button's target provides the space below the divider. Apply extra padding there only from 768px up.
- Compare 555px and 556px in both styles. With 8px page gutters the container crosses 540px. The actions stay on the second row at the same height until the layout changes at a container width of 620px.

### Dashboard meal timeline

Share marker sizes, the gap before the label, slot heights and edge compensation with the skeleton through `_meal-timeline-layout.scss`. Keep empty slots at 44 px on phones and 56 px on desktop. Align the marker with the meal title even when the time moves below it. Keep the diary action centered in its 32 px header slot and reserve a 40 px phone target clear of the list.

### Dashboard goal setup spacing

Use compact card padding and the compact gap above the desktop action. Keep the illustration width and text clearance together in the component. Use the compact layout on phones and in desktop cards narrower than 540px. On phones align the visible button with the side inset while keeping its touch target. Check the first and resumed steps in both styles.

### Day summary and day pulse spacing

The chart and skeleton share `stacked-chart.spacing` and `stacked-chart.layout`. Resolve container units and percentages against the consuming grid. Keep the plot inset at half the slider thumb width. The summary owns the body height shared by data, details and placeholders. The pulse owns its trace height. Hints use shared spacing because the overlay renders outside the card.

Compare both styles on phones and desktop with zero, one and several meals. Include the nutrient details, the loading state and the transition at 768px.

### Dashboard nutrition trend

Share the plot, column layout and period switch width with the empty-week placeholder through `_nutrition-trend-layout.scss`. Use the same card section gap on both sides of the vertical divider. Place the day below the plot on phones and in desktop cards up to 720 px wide. The 720 px container boundary must not change the height of a phone plot. Check both styles at 736, 737 and 767 px and compare loading with the empty week on narrow and wide desktop cards.

### Dashboard fasting card spacing

The timer, plan, check-in and placeholder use the shared heights in `_fasting-layout.scss`. Narrow columns may move the action below the progress bar without changing card height. Keep the time labels aligned with the content edges. Inset the progress bar on both sides so the marker stays inside at 0% and 100%. Check the icon gap, the cycle day on narrow phones and the 480px container boundary in both styles.

### Dashboard hydration card spacing

Keep the overview, custom portion and history panels at the same height. Align their headings and put pagination in the history header. On phones, keep 44 px touch targets around the 32 px action buttons. Use card spacing tokens between portion presets. Only the portion input needs border widths for padding, to compensate for the thicker underline on focus.

Share the glass layout with the loading placeholder through `_hydration-layout.scss`. Without a goal, keep the total and empty glass visible, offer goal setup and omit the progress indicator.

## Initial Page Loading

Apply this pattern when adding or redesigning a data-driven SPA page.

For independently loading cards use [the UI kit loading contract](projects/fd-ui-kit/COMPONENTS.md#fd-ui-card). Bind `[loading]` to `fdUiCardLoading(pending, hasCurrentData)`. Provide one direct `ng-template fdUiCardSkeleton` and one direct `ng-template fdUiCardContent`. The card marks itself busy and provides one accessible loading indicator by default. Use plain skeleton shapes in the first template. Keep ready header and footer actions outside both templates. Skip the loading input on static cards.

Derive availability from the result for the requested key. A saved empty response for the same key counts as current data. Keep the empty state visible during refresh. Clear old results when the key changes. Preserve the view and its keyboard focus during a same-key refresh. The [weekly analysis preview](src/app/features/weekly-check-in/components/weekly-analysis/weekly-analysis.html) waits for both the selected week and the matching report.

- Show a skeleton only while the first request is pending and the view has no usable data. Keep the page header and other ready sections in place. Render the empty or error state as soon as the request settles. Never delay rendering to keep a skeleton visible.
- Keep ready controls outside the inert skeleton and any template that is recreated on load or retry. For example, Today's meal entry uses session roles and the selected date. Render it once so a pending dashboard request, a late offer or an error cannot displace it or discard a draft. If only one value is missing, reserve space for that value alone.
- Match a placeholder's outer bounds to the loaded card wherever its dimensions are known. Share the card's layout rules and size each shape to the visible surface. Check both Modern and Classic before and after the first response.
- During refresh, filtering or pagination, preserve the visible layout. Mark the updating region busy and temporarily disable only conflicting actions. Keep the rest of the page usable.
- The page owns the grid, card order and visibility. Reuse its containers, spacing tokens, breakpoints and known user preferences in both states. Reserve space for predictable content and avoid guessing conditions that require the response.
- Match retained data to the active user, date range, filters and page. A successful empty response counts as current. For a catalog or a grid fetched together, put one [loading frame](src/app/features/lessons/pages/list/lessons-list-page.html) around the results and keep filters outside. The frame supplies the accessible status. Its inert first-load template can reuse a page skeleton for layout. Use separate frames for [independent queries](src/app/features/dietologist/pages/client-dashboard/client-dashboard.html). Keep local action feedback on the relevant control, including saves and loading another chunk of a list.
- For configurable pages, pass the shared loading state to each widget frame. The [dashboard widget frame](src/app/features/dashboard/pages/dashboard-sections/dashboard-block/dashboard-block.html) uses `fd-ui-card` with `layout="frame"` because each widget supplies its own surface and spacing. Keep the skeleton beside the widget. Instantiate charts, timers and secondary requests only through the lazy content template. For a fixed layout, a [feature skeleton](src/app/features/goals/pages/goals-editor/goals-skeleton.html) can share the page's layout styles.
- For a shared request, set `loadingFeedback="group"` on each participating card. Each card retains `aria-busy`. The page provides one loading announcement and one shared indicator during refresh. For the first request use one [`fd-page-skeleton`](src/app/components/shared/page-skeleton/page-skeleton.html) around the placeholders and [`fd-skeleton`](src/app/components/shared/skeleton/skeleton.ts) for shapes. The wrapper announces one localized loading status, hides decorative content from assistive technology and provides one optional fade. Keep placeholders free of interactive controls and per-shape animations. Respect reduced motion.

When adding a page or changing its layout, add or update its scenario in [page-skeletons.spec.ts](e2e/client-smoke/page-skeletons.spec.ts). Hold the first response, compare the position and size of key sections before and after release at 390px and 1440px, and check overflow, accessibility and reduced motion. Cover refresh, empty and error states in feature tests.

Run the focused checks from `FoodDiary.Web.Client` with `npm run test:e2e:client:smoke -- page-skeletons.spec.ts`.

## Navigation and in-place actions

Across the app, use the same cues in both Modern and Classic, on phones and desktop. Choose the icon by what happens when the user activates the control.

- A labeled forward action that opens another page ends with a single small `chevron_right`. Place it immediately after the label with `fd-gap-card-inline` and omit the leading action icon. Use a link for a direct destination. Keep the chevron decorative and inside the same focus and tap target as the text.
- An action that edits, saves, opens a dialog or changes the current card stays without a navigation chevron. A leading action icon can clarify its purpose, such as `add` for an inline measurement or `history` for water history inside the card.
- On the dashboard, cycle setup, profile setup and weight and waist history open dedicated pages. Apply the same rule to both empty and populated cards.

This convention covers labeled actions in content. Back controls, tab bars, paging controls and disclosure indicators retain their own semantics.

## Responsive Control And Header Sizes

Use the same tokens and component contracts across palettes and both UI styles.

| Role                                        | Fine pointer        | Coarse pointer      |
| ------------------------------------------- | ------------------- | ------------------- |
| Standard page, form or dialog action (`md`) | 40px minimum height | 44px minimum target |
| Toolbar icon (`appearance="toolbar"`)       | 38px square         | 44px square         |
| Small secondary action (`sm`)               | 32px minimum height | 44px minimum target |
| Explicit prominent action (`lg`)            | 48px minimum height | 48px minimum target |

Keep `lg` for prominent authentication and public landing actions. Fasting controls and unsaved-change dialog actions use the standard size. Equivalent toolbar buttons must not acquire page-local widths. Explicit dense secondary rows retain their documented compact exception; image surfaces and data-visualization geometry are separate contracts.

At widths up to and including 768px, page-title utilities use `--fd-text-page-title-mobile-size` (1.375rem, 22px at the default root font size). `fd-page-header` uses `--fd-space-card-inline-gap` (4px) for vertical padding and `--fd-size-control-touch` (44px) for its minimum height. Let the header grow when text wraps. Separate the title and subtitle with `--fd-space-card-tight-gap` (2px). Center back and action buttons beside the complete text block without negative vertical margins. Action targets stay 44px on touch screens. Custom page headings must use the same title utilities.

Use `--fd-space-card-content-gap` between a card header and its body at standard density. On compact phone cards use the heading gap from [Phone cards](#phone-cards). Keep a title and its immediately related explanatory sentence together with `--fd-space-card-inline-gap` (4px).
