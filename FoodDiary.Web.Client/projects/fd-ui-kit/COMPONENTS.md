# Food Diary UI Kit

This document describes the shared UI components from `FoodDiary.Web.Client/projects/fd-ui-kit` and how to use them.
It is intended as a quick reference for feature work.

For tooltip and accessible-name rules, see `ACCESSIBILITY_AND_TOOLTIPS.md`.

## Usage

### Compact data tables

Use the global `fd-data-table` utility for read-only summary tables. Keep native
`table`, `thead`, `tbody` and `th` semantics; provide an accessible table name,
`scope="col"` on column headings and `scope="row"` on row headings.
Add `fd-data-table__number` to numeric headings and cells for end alignment,
tabular digits and unbroken values. The three-column summary pattern reserves
30% for each numeric column and lets the label use the remaining space.

The shared pattern owns typography, 40px minimum row height, cell spacing and
dividers (without a trailing divider). Rows grow when labels or headings wrap.
Feature styles may add semantic colors and markers. Do not repeat table spacing
or typography in consumers. These read-only rows do not need touch targets;
interactive controls retain their usual accessible target sizes.

Styles are included through `src/styles/utilities.scss`. See Storybook
`Foundation/Data tables` for the theme and density preview.

### Configurable data tables

Use `FdUiTableSortHeaderComponent` on a native `th`. Set `[fdUiTableSort]`
to the active direction, `null` for a sortable inactive heading, or `undefined`
for a plain heading. Provide a localized `label` and handle
`fdUiSortSelected` in the owning page. For a paged API, request the new
order from the server and start from page one.

Open `FdUiTableColumnsDialogComponent` with current and default layouts,
column labels, and any required columns. Required columns remain visible and
can be moved. The dialog returns the new layout on Save. Apply the layout to
both headings and row cells. The application owns persistence, sorting keys,
and row rendering. See Storybook `Foundation/Configurable table`.

Page bodies and `fd-ui-dialog` use a short entrance animation. Use the app's
`fd-motion-enter` utility for newly revealed inline panels. These entrances respect
`prefers-reduced-motion`; avoid applying them to content that updates continuously.

Toast/hint entrances, card/button effects, switches, floating labels and chart
geometry transitions also opt in through `prefers-reduced-motion: no-preference`.
State changes still render immediately with reduced motion. The input's
nonvisual autofill animation remains enabled because its `animationstart` event
synchronizes the control value. Run `npm run test:motion` for these CSS contracts.

Prefer importing from the barrel:

```ts
import { FdUiInputComponent, FdUiSelectComponent, FdUiButtonComponent } from 'fd-ui-kit';
```

All components are **standalone** and can be listed in a component `imports` array.
Most form controls implement **ControlValueAccessor** and work with `formControlName`/`ngModel`.

For a region with its own palette, put `fd-theme-scope` on the same element that
defines its semantic color tokens. It resolves UI-kit aliases (including button
colors) against that region rather than inheriting aliases already resolved on
the document. The class does not choose a palette or modify account preferences.

## Field sizes

Most inputs accept `size` (`'sm' | 'md' | 'lg'`). The default is `md`.

Disabled fields use the theme's `--fd-bg-control-disabled` fill. Read-only text
inputs and textareas share that fill and retain keyboard focus and text selection.
Active date and time pickers keep their regular surface even when direct typing
is unavailable. For a read-only input that opens a picker, use
`fillColor="var(--fd-bg-surface-raised)"`. See **Input / Field States** in Storybook.

Text inputs, textareas, dates and times display focus around the complete rounded
field. The application focus foundation excludes their inner controls to avoid a
second rectangular outline; forced-color mode retains an outline on the wrapper.

`fd-ui-date-input` accepts `allowYearSelection` for distant dates such as birthdays.
It forwards this option to `fd-ui-calendar`, whose year selector respects `min` and
`max`. Browsing another year does not change the value until a day is selected.
Manual date drafts continue to block invalid saves while their error message is
shown after leaving the field. `invalidDateLabel` takes precedence over a generic
Signal Forms validation error for an invalid manual date.

`fd-ui-input` forwards `name` to its native input, defaulting to the control's
`id`. Provide stable IDs for account fields so native form serialization and
password managers retain the field identity. Identifier, password and search
controls disable spelling correction and capitalization; ordinary prose keeps
the browser defaults. Use `autocomplete="username webauthn"` for login identifiers
when the sign-in flow also requests conditional passkey autofill.

## Typography

Shared typography should come from the design-system semantic layer rather than ad-hoc `font-size` and `font-weight` values inside feature styles.

Use the global semantic classes when styling projected content or app-level markup:

- `.fd-ui-page-title`
- `.fd-ui-page-subtitle`
- `.fd-ui-section-title`
- `.fd-ui-card-title`
- `.fd-ui-meta-text`
- `.fd-ui-body-sm`
- `.fd-ui-caption`
- `.fd-ui-field-label`
- `.fd-ui-field-label--floating`
- `.fd-ui-helper-text`
- `.fd-ui-error-text`

Back these classes with CSS variables from `src/styles/design-tokens.scss`. Component internals should prefer those variables over hardcoded typography values.

## Components

Nutrient colors use the shared `--fd-color-nutrition-*` tokens: protein is turquoise and carbohydrate is blue in every palette. Charts use the corresponding `--fd-color-chart-*` aliases; dark mode raises their contrast. Keep summaries, icons and legends on these semantic tokens rather than brand colors.

### Forms and validation

Use `FdUiFormDirective` in component imports for `<form [formRoot]="fields">`.
It composes Angular's Signal Forms `FormRoot` and moves focus to the first
invalid control after an unsuccessful submission. Submit buttons stay enabled
for validation attempts; keep pending-request, upload and unavailable-context
guards. Validation and API handlers still reject invalid values.

UI-kit fields accept the framework's `errors` and `touched` state. They display
translated validation errors after interaction, with associated descriptions
and invalid state. An explicit `error` message takes precedence. Composite
fields expose `focus()` for keyboard/error navigation. For an action outside
a form, mark the field tree touched, reject invalid data and use
`focusFirstInvalidField(fields)` to select the correction point.

### Template modal panels

Use `FdUiModalDirective` for an existing custom sheet instead of implementing a
second modal lifecycle. It portals the template through `FdUiDialogService`, so
browser Back, Escape, focus trapping/return, background `inert`, and scroll
blocking are shared with component dialogs. The template supplies its own
layout and backdrop; do not add another `role="dialog"` or focus trap inside it.

```html
<ng-template
    [fdUiModal]="panelOpen()"
    [fdUiModalDisableClose]="saving()"
    fdUiModalLabelledBy="panel-title"
    (fdUiModalClosed)="panelOpen.set(false)"
>
    <!-- Custom sheet layout, labelled heading, backdrop and explicit close action. -->
</ng-template>
```

`fdUiModalLabel` supplies a name when there is no visible heading. Set the open
state to false on `fdUiModalClosed`. The dismissal guard blocks Back/Escape;
explicit close/backdrop actions must honour the same busy state. Destroying
the owner always cleans up its overlay. The `surface` service preset reserves
the full viewport for custom panel layouts without fullscreen dialog padding.

### Charts

The chart primitives are SVG-based and intended for Food Diary UI needs rather than general-purpose analytics. They do not depend on Chart.js and should be preferred for compact dashboard cards, mobile views, and simple nutrition/body trend visuals.

#### `fd-ui-pie-chart`

Circular distribution chart.

**Inputs**

- `title?: string`
- `segments?: FdUiPieChartSegment[]`
- `emptyLabel?: string`
- `showLegend?: boolean` (defaults to `true`)
- `compact?: boolean` (defaults to `false`)
- `variant?: 'donut' | 'pie'`

Compact mode uses one column and lets the chart shrink below 148px. The legend stays visible unless you turn it off. Empty charts keep `emptyLabel` in their accessible name and omit the separate empty row in compact mode.

Project a custom label into the center of a donut. By default the center shows `title` or the segment total. Set `title` to include the projected value in the accessible name.

```html
<fd-ui-pie-chart [segments]="segments" [compact]="true" [showLegend]="false" [title]="energyLabel">
    <span>{{ energyLabel }}</span>
</fd-ui-pie-chart>
```

#### `fd-ui-progress-ring`

Accessible circular progress indicator with a shared rounded SVG treatment, reveal animation, and projected center content.

**Inputs**

- `value: number`
- `max?: number` (defaults to `100`)
- `ariaLabel: string`
- `ariaDescribedBy?: string`
- `focusable?: boolean`

**CSS variables**

- `--fd-progress-ring-size`
- `--fd-progress-ring-stroke-width`
- `--fd-progress-ring-color`
- `--fd-progress-ring-track-color`
- `--fd-progress-ring-duration`

#### `fd-ui-level-indicator`

Compact four-step level indicator for difficulty, proficiency, signal strength, or similar ordinal values. It is decorative by default and should be paired with a visible text label.

**Inputs**

- `filledCount?: number` (clamped to `0..4`, defaults to `0`)

#### `fd-ui-bar-chart`

Categorical columns fill equal-width cells across the plot with a fixed token-based gap. Labels stay centered under their corresponding columns, including the first and last columns and custom bar widths. Labels use their text width independently of bar width; those that would overlap are hidden and restored as the chart resizes. All bars keep their complete accessible names and keyboard focus targets.

Responsive bar chart for simple comparisons and scaled categorical time series. Categorical mode supports single, grouped, and stacked bars, missing categories, Y-axis labels, units, highlighted labels, and reference lines.

Categorical bars are keyboard-focusable and expose their category and values through accessible labels. Their container remains visible to assistive technology; duplicate axis and category labels are hidden.

**Inputs**

- `title?: string`
- `items?: FdUiBarChartItem[]`
- `emptyLabel?: string`
- `showLabels?: boolean`
- `categories?: FdUiBarChartCategory[]`
- `selectable?: boolean` â€” makes category columns keyboard-accessible toggle buttons; `categorySelected` emits the clicked category index. Set `highlighted` on the selected category.
- `layout?: 'single' | 'grouped' | 'stacked'`
- `horizontalEdgeInset?: 'none' | 'default'` (defaults to `none`; with custom column widths, aligns the first and last columns with the plot edges; `default` centers them in their cells)
- `axisUnit?: string`
- `axisTicks?: number[]`
- `axisValueFormatter?: (value: number) => string`
- `scaleMaximum?: number`
- `referenceLines?: FdUiBarChartReferenceLine[]`

**CSS variables**

- `--fd-bar-chart-height`
- `--fd-bar-chart-axis-width`
- `--fd-bar-chart-label-height`
- `--fd-bar-chart-reference-label-space`
- `--fd-bar-chart-bar-width` (defaults to `100%` of the category cell)
- `--fd-bar-chart-unit-style`, `--fd-bar-chart-unit-weight`, `--fd-bar-chart-unit-opacity` â€” categorical axis unit typography. Unit style defaults to `italic`; consumers do not need to repeat it.
- `--fd-bar-chart-group-width` (defaults to `100%` of the category cell)

#### `fd-ui-trend-chart`

Use this controlled chart for short, evenly spaced periods such as three or seven days.
It shares the categorical axis and reference surface with `fd-ui-bar-chart`.
The existing bar chart supports grouped comparisons and dense datasets.

For a single horizontal reference, project a localized `<span fdTrendReferenceLabel>…</span>` into the chart. The label follows the reference scale and leaves the date buttons clickable. Supply it only when the plot has room. With varying daily targets, show the selected day's target in the caller's summary.

- Set `title` to a localized group name and `categories` to a readonly array of `FdUiBarChartCategory`.
- A newline in a category label separates the small caption from the main label, for example `Mon\n16`. Provide a localized `ariaLabel` for each date, especially a date with no records.
- In `mode="bars"` each column stacks its nonnegative values in order and shows their sum. Supply parts in the same unit as the total. In `mode="line"` supply one value per date or set `multipleLines` for independent series. Keep the order consistent and supply null for each missing observation. All series share one unit.
- `comparisonValues` uses the same axis and dates as the current period. In bars mode a wider, muted bar sits behind the current bar. The label belongs to the foreground bar if present, otherwise to the only visible bar. In line mode a dashed line with hollow markers shows the previous period. Supply null for missing values and include both periods in localized accessible labels.
- Use `dense` for longer periods. Supply a short label and a descriptive `ariaLabel` for every category. The chart measures the space between labels on resize and hides overlapping ticks, keeping a selectable column and a tooltip for every category. Arrow keys, Home and End move focus. Enter and Space select.
- Empty arrays and all-null values mean missing data. They leave a selectable gap in the curve. Zero remains a recorded value.
- Set `[showValues]="false"` when a separate readout shows the selected day's values. Dates and missing-day markers remain visible.
- `axisUnit` appears in italics above the automatic vertical scale. Both hide at container widths up to 350px or with no records and no target. `axisValueFormatter` formats the scale and totals. A positive `referenceValue` draws a dashed target and participates in scaling.
- The native column buttons emit the zero-based index through `categorySelected`, including for dates without records. Set `highlighted` on the active category to keep the selection in sync with a detail panel.
- `--fd-trend-chart-height` controls the entire chart including its dates and axis unit. The default is 280px.
- `--fd-trend-chart-weekday-space` reserves space for the weekday above a date. `--fd-trend-chart-date-inset` sets the gap below the date inside each column.
- For a changing target, pass `referenceValues` in category order. This overrides `referenceValue` and draws one step per category on the same scale. Missing, null and nonpositive values leave a gap by default. Include each applicable target in its category's accessible label.
- Set `allowZeroReference` when an explicit zero is a valid target. The chart draws it on the baseline for both constant and changing targets. Supply null for dates without a target.
- Set `connectReferenceGaps` to draw one dashed line between known targets. It steps at the start of the next known target and stops at the last one. Keep missing targets unset in labels and summaries.

See Storybook `Components/Charts/Trend Chart` for interactive examples.

For nutritional trend plots, `--fd-color-nutrition-plot-proteins`, `--fd-color-nutrition-plot-fats`, `--fd-color-nutrition-plot-carbs` and `--fd-color-nutrition-plot-fiber` provide the same colors for bars, lines, markers and sparklines. Use the regular text tokens for labels.

#### `fd-ui-line-chart`

Responsive line chart for compact trends and sparklines. With axes enabled, the plot starts next to the label column without extra horizontal inset. Units appear once above the Y axis by default; tooltips retain the unit. X labels become sparser in narrow containers without removing data points. Their rendered bounds are checked again after resizing, text changes or font loading to keep labels from colliding, including the final date. Axes reserve the measured height of visible labels, including rotated text and additional wrapping in localized multiline captions. With axes shown, out-of-range targets render a directional badge without a horizontal line at a false scale value.

`locale` controls number formatting (defaults to Angular LOCALE_ID). `axisUnit` overrides the header unit; `axisValueSuffix` explicitly opts into a suffix on every tick.

**Inputs**

- `title?: string`
- `points?: FdUiLineChartPoint[]` (`xPosition` optionally places a point proportionally from `0` to `1`, `showMarker` overrides `showPoints` for a single recorded value)
- `referenceLines?: FdUiLineChartReferenceLine[]` (horizontal solid/dashed markers; out-of-range values show a directional edge badge without a line, or can be hidden)
- `emptyLabel?: string`
- `lineColor?: string`
- `fillColor?: string`
- `showArea?: boolean`
- `showPoints?: boolean`
- `valueSuffix?: string` (used in axes, tooltips, and accessible summaries)
- `axisValueSuffix?: string | null` (overrides the Y-axis suffix while preserving `valueSuffix` elsewhere)
- `axisUnit?: string` (renders a compact unit label directly above the highest Y-axis value)
- `verticalEdgeInset?: 'default' | 'none'` (controls whether the plotted values reserve space at the top and bottom edges)
- `horizontalEdgeInset?: 'none' | 'default'` (defaults to `none`, aligning the first and last categories with the plot edges; use `default` to center them in their edge cells)
- `axisValueFormatter?: ((value: number) => string) | null` (formats Y-axis numbers without changing tooltip values)

**CSS variables**

- `--fd-line-chart-height`
- `--fd-line-chart-stroke-width`, `--fd-line-chart-stroke-opacity` and `--fd-line-chart-axis-opacity` tune the line and baseline for small sparklines.
- `--fd-line-chart-point-size` (defaults to `10px`; use smaller markers for compact sparklines)
- `--fd-line-chart-y-axis-gap` (defaults to `--fd-space-card-section-gap`, reserving room between Y labels and edge markers)
- `--fd-line-chart-y-axis-label-right` (defaults to `0`; positive values inset labels inside the axis column)
- `--fd-line-chart-y-axis-width` (defaults to `fit-content(112px)`)

#### Shared cartesian chart sizing and legends

Both bar and line charts accept `size?: 'default' | 'large'`. The default preserves compact chart sizing. `large` reserves the same plot and single-line date-axis height (300px, or 240px on mobile), unit clearance and label spacing for categorical bars and lines with `xAxisLabelLayout="stacked"`. Use it when switching between chart types instead of overriding their individual height variables. Empty large line charts retain that height too.

`fd-ui-chart-legend` renders `items: readonly FdUiChartLegendItem[]` (`label` and `color`) with the same markers, typography and responsive grid for every chart type. Long labels wrap inside their cells. `[visible]="false"` hides the legend from sight and assistive technology while reserving its space, so switching to a metric without a legend preserves the card height.

Line charts use this legend automatically for multiple series. Set `[showLegend]="false"` to compose one shared legend below interchangeable charts; derive both the legend and series from the same labels and colors.

### Inputs

#### `fd-ui-input`

Universal single-line input.

Use `appearance="quantity"` for a centered numeric amount between decrement and increment controls. Supply an accessible name when omitting the visible field label.

The `id` input identifies the native input control and its label. The component host does not repeat that ID.

Call `readNativeValue()` after the input has rendered to read the current native string, including an empty value. Use it when a browser may have changed the field without emitting an input event. Reading leaves the bound form value unchanged.

Trailing button space is reserved only when `suffixButtonIcon` is supplied. Text units participate in the field layout, leaving the remaining width for the value in compact forms.

Project an additional action with `fdInputSuffix` to place it inside the field beside the existing suffix button, for example a barcode scanner beside search clearing. The actions reserve their own space and keep independent focus. Give projected actions an accessible name, `type="button"`, and their own disabled binding when needed.

**Inputs**

- `label?: string`
- `ariaLabel?: string` (accessible name for compact controls without a visible label)
- `placeholder?: string`
- `type?: 'text' | 'number' | 'password' | 'email' | 'tel' | 'url' | 'date' | 'datetime-local' | 'time'` (default `text`)
- `error?: string | null`
- `required?: boolean`
- `readonly?: boolean`
- `maxLength?: number`
- `minimum?: string | number` (opt-in native lower bound for number/date/time inputs)
- `numberNormalizer?: (value: number | null) => number | null` (opt-in normalization of numeric edits and autofill; keeps the visible value and emitted value consistent, including repeated edits at the same boundary)
- `step?: string | number`
- `size?: 'sm' | 'md' | 'lg'`
- `fillColor?: string | null` (custom background)
- `prefixIcon?: string` (icon name)
- `prefixIconColor?: string | null` (CSS color for the decorative icon, e.g. `var(--fd-color-teal-500)`. Omit or reset to `null` for the theme default.)
- `floatLabel?: 'auto' | 'always'` (default `auto`). Use `always` to keep the label on the border and the empty placeholder visible after blur.
- `suffixText?: string` (unit on the right, announced through `aria-describedby`). See the MeasurementTarget story for a numeric field that shows a dash when empty and emits `null`.
- `suffixButtonIcon?: string` (icon name)
- `suffixButtonAriaLabel?: string`

**CSS variables**

- `--fd-input-height`
- `--fd-input-radius`
- `--fd-input-border`
- `--fd-input-hover-border`
- `--fd-input-focus-border`
- `--fd-input-focus-shadow`
- `--fd-input-surface`
- `--fd-input-label-bg`
- `--fd-input-control-padding-left`
- `--fd-input-control-padding-right`
- `--fd-input-control-font-size`

**Outputs**

- `suffixButtonClicked`

**Example**

```html
<fd-ui-input
    label="Name"
    placeholder="Enter name"
    [required]="true"
    [suffixButtonIcon]="'close'"
    (suffixButtonClicked)="clear()"
    formControlName="name"
></fd-ui-input>
```

#### `fd-ui-textarea`

Multi-line input. Add the `fd-ui-textarea-wrap-label` class to let a long question
wrap inside an empty field. The floating label stays on one line.

**Inputs**

- `label?: string`
- `placeholder?: string`
- `error?: string | null`
- `required?: boolean`
- `readonly?: boolean`
- `rows?: number` (default `4`)
- `autosize?: boolean` (default `false`) grows with the text and uses `rows` as the minimum.
- `maxLength?: number`
- `size?: 'sm' | 'md' | 'lg'`
- `fillColor?: string | null`

#### `fd-ui-select`

Dropdown select based on the design-system menu/overlay primitives.
Call `openMenu()` after the field is visible to open the list from a shortcut. Disabled or already open fields ignore the call.
The open listbox receives keyboard focus, uses `ariaLabel` or `label` as its accessible name, and exposes the active option through `aria-activedescendant` as keyboard navigation moves it.
Selecting an option with Enter, Space, or a pointer closes the menu and returns focus to the trigger so keyboard navigation can continue.
When the listbox is open, arrow keys, Home, End, and typing the first letter of an option move the active option without changing the value.
If options update before they render, keyboard activation applies to the displayed option while it remains available.
Tab and Shift+Tab dismiss the open menu without changing the value and continue to the next or previous control in the normal tab order.

Long option lists scroll within a bounded menu. Opening the menu and navigating with arrows, Home, or End keeps the active option visible.

Use `appearance="text"` with `ariaLabel` and no visible `label` for compact toolbar sorting. It preserves the selected value, chevron, focus ring, listbox and keyboard behavior without an input background or border. The default `appearance="field"` is unchanged.

**Inputs**

- `label?: string`
- `placeholder?: string`
- `error?: string | null`
- `required?: boolean`
- `size?: 'sm' | 'md' | 'lg'`
- `fillColor?: string | null`
- `options?: FdUiSelectOption<T>[]`. An optional `shortLabel` on an option abbreviates the selected value in the trigger. The menu and title keep the full `label`.
- `prefixIcon?: string` (decorative icon before the value)
- `prefixIconColor?: string | null` (CSS color for the icon, defaults to the theme's muted color)
- `floatLabel?: 'auto' | 'always'` (default `auto`). Use `always` to pin the label to the border and keep the placeholder visible until the user selects an option.

**Outputs**

- `optionSelected: FdUiSelectOption<T>` emits the original option after a user selection changes the value model. The option can carry a null value when the options explicitly allow it. Reselecting the current value or writing a parent value does not emit this event.

**CSS variables**

- `--fd-select-height`
- `--fd-select-radius`
- `--fd-select-border`
- `--fd-select-surface`

**Types**

```ts
export interface FdUiSelectOption<T = unknown> {
    value: T;
    label: string;
    hint?: string;
}
```

Changing `options` while the select is open keeps the active index within the current list. Empty lists have no active option; Enter and Space leave the model unchanged, and Escape or Tab still dismiss the list.

#### `fd-ui-calendar`

Inline calendar primitive for custom date pickers and date popovers.
Pass `referenceToday` to highlight today in the profile time zone. Set `latestSelectableDate` to keep later dates read-only while allowing month navigation up to `max`.

**Inputs**

- `value?: Date | null`
- `displayMonth?: Date | null`
- `min?: Date | null`
- `max?: Date | null`
- `weekStartsOn?: 0 | 1`
- `appearance?: 'standalone' | 'embedded' | 'month-grid'` defaults to standalone. The embedded month grid fills its container, shows only dates in the visible month and uses filled days for danger, hatched days for warning and dots for brand markers.
- `markers?: readonly { date: string; tone: 'brand' | 'danger' | 'warning'; label: string }[]` (visual dots with labels included in each date's accessible name; identical markers on one date are coalesced)

**Outputs**

- `dateSelected: Date` emits the accepted local day after the selection model updates. Week mode emits the existing normalized week start. Parent value changes and disabled dates do not emit this event.

#### `fd-ui-date-input`

Date input (value as `YYYY-MM-DD`).

Provide a localized `clearAriaLabel` to enable the optional clear button. It emits `null` and returns focus to the field when the button held focus.

Escape closes an open calendar without dismissing its enclosing dialog, including when focus remains on the calendar button. Once the calendar is closed, Escape remains available to the enclosing dialog.

After date selection or Escape, focus returns from inside the calendar to the control that opened it. The date field is the fallback for programmatic opening. Closing preserves focus that already moved outside the calendar.

The calendar popup is a named modal dialog. It uses `pickerAriaLabel`, then `label`, then the localized “Choose date” fallback. Opening it focuses the active calendar day; Tab stays inside the popup until selection, Escape or a backdrop click closes it.

**Inputs**

- `label?: string`
- `placeholder?: string`
- `todayLabel?: string` (optional localized text displayed when the selected value is the local current date)
- `yesterdayLabel?: string` (optional localized text for the previous local calendar day)
- `error?: string | null`
- `required?: boolean`
- `size?: 'sm' | 'md' | 'lg'`

The read-only field updates relative labels when the local day changes. Manual input continues to show the editable date. Both date and time pickers adjust their position to stay inside the viewport when a field sits near an edge.

#### `fd-ui-time-input`

Time input (`HH:mm`) with a 24-hour picker. Enter, Space or Arrow Down opens the named dialog and focuses the selected hour. Tab moves through the hour and minute buttons inside the dialog; Enter or Space selects a button. Selecting a minute or pressing Escape closes the picker and restores focus to its trigger. The labelled button groups expose the selected values through `aria-pressed`.

The minute list scrolls to the closest available minute. The model retains its exact minute until a minute is selected.

**Inputs**

- `label?: string`
- `pickerAriaLabel?: string` (overrides the field label for the picker button and dialog; localized hour/minute labels provide a fallback)
- `hoursLabel?: string` (default `Hours`)
- `minutesLabel?: string` (default `Minutes`)
- `placeholder?: string`
- `error?: string | null`
- `required?: boolean`
- `size?: 'sm' | 'md' | 'lg'`

#### `fd-ui-datetime-input`

Date + time input (value as `YYYY-MM-DDTHH:mm`).

The label targets the nested date field. Without a visible label, the date field uses a visually hidden localized label. The time field and picker button each have a localized accessible name. Standalone hosts without a translation provider use English labels.

**Inputs**

- `label?: string`
- `placeholder?: string`
- `error?: string | null`
- `required?: boolean`
- `size?: 'sm' | 'md' | 'lg'`

#### `fd-ui-date-range-input`

Date range wrapper with two date inputs. Each calendar is bounded by the other endpoint: the start cannot be after the end, and the end cannot be before the start. A single-day range is allowed.

**Inputs**

- `startLabel?: string`
- `endLabel?: string`
- `startPlaceholder?: string`
- `endPlaceholder?: string`
- `size?: 'sm' | 'md' | 'lg'`

**Type**

```ts
export type FdUiDateRangeValue = { start: Date | null; end: Date | null };
```

#### `fd-ui-date-picker-button`

Compact date trigger with overlay calendar. The optional `locale: string | null` input sets the calendar language and updates when the application language changes.

#### `fd-ui-week-picker`

Week navigation control with previous/next actions and an overlay calendar that selects complete week rows.
Opening the calendar moves focus to the active week. Escape or selection closes the dialog and returns focus to its launcher when focus was inside the calendar.

**Inputs / model**

- `value: Date` (model; normalized to the configured Monday-start week)
- `compact?: boolean` uses short months and keeps the year in the accessible description. Use `fdUiWeekRange(monday, locale, 'compact')` to match the displayed label and full date description in related content.
- `min?: Date | null` (earliest selectable week)
- `max?: Date | null` (latest selectable week; defaults to the current week)
- `locale?: string | null` (runtime locale for the range and calendar; falls back to `LOCALE_ID`)
- localized labels: `panelTitle`, `currentWeekLabel`, `returnToCurrentWeekLabel`, `previousWeekAriaLabel`, `nextWeekAriaLabel`, `openCalendarAriaLabel`

The component reuses `fd-ui-calendar` with `selectionMode="week"`. The calendar keeps `selectionMode="date"` and standalone appearance by default for existing date inputs.

**Inputs**

- `value?: Date | null`
- `min?: Date | null`
- `max?: Date | null`
- `ariaLabel?: string`
- `hint?: string | null`
- `icon?: string`

#### `fd-ui-nutrient-input`

Specialized numeric input for nutrition cards.

In narrow cards, the label and unit may wrap onto separate lines; the unit fragment stays together. Group cards with a readable minimum width so a numeric value can fit without clipping (see `NarrowNutritionGroup`).

In number mode, emits numbers or `null` for an empty field. Decimal commas are normalized; a leading minus sign is preserved for form validation. Incomplete numeric input emits `NaN` while retaining the typed text.

**Inputs**

- `label: string`
- `icon?: string` (icon name)
- `placeholder?: string` (default `0`)
- `name?: string`
- `type?: 'text' | 'number'` (default `number`)
- `step?: string | number`
- `min?: string | number`
- `max?: string | number`
- `required?: boolean`
- `readonly?: boolean`
- `error?: string | null`
- `tintColor?: string` (background tint)
- `textColor?: string` (label/value color)
- `size?: 'sm' | 'md' | 'lg'`
- `variant?: 'tinted' | 'outline'`
- `labelUppercase?: boolean`
- `valueAlign?: 'center' | 'left'`

### Buttons

#### `fd-ui-icon`

Shared ligature icon wrapper used by the design system.

**Inputs**

- `name: string`
- `size?: 'sm' | 'md' | 'lg' | 'xl' | number`
- `decorative?: boolean` (default `true`)
- `ariaLabel?: string | null`
- `fontSet?: string | null`

#### `fd-ui-button`

Primary button component.

Follow the [app navigation convention](../../STYLE_GUIDE.md#navigation-and-in-place-actions) for labeled actions. For a forward page transition, project the label followed by `<fd-ui-icon name="chevron_right" size="sm" />` inside a `fd-row fd-align-center fd-gap-card-inline` span. Leave the leading `icon` input unset. In-place actions keep their action icon when useful and omit the trailing chevron.

The native `hidden` attribute on the component host removes the button from layout and keyboard navigation. Bind `[hidden]` when the action should remain mounted while temporarily unavailable.

On coarse-pointer devices, standard buttons retain a 44px minimum target through `--fd-size-control-touch`. Requested `lg` actions remain 48px; reserve these for prominent authentication or public landing-page actions. Ordinary page, form and dialog actions use the default `md` size. Toolbar actions are square: 38px with a fine pointer and 44px with a coarse pointer. Do not add page-local width overrides to equivalent toolbar buttons.

Dense secondary action rows can explicitly set `--fd-button-touch-min-size: var(--fd-size-control-sm)` to use a 32px minimum while preserving each button's requested size. Keep this exception scoped to the compact row with sufficient separation; it controls both minimum width and height. Standard 44px actions do not need a local override.

Danger buttons retain red destructive semantics across themes. Solid fill pairs the darker danger palette with white text; outline and text fills mix the theme's danger and text tokens for readable labels, including hover and active states. Customize these through the existing `--fd-button-danger-*` tokens rather than changing the global danger color.

Primary outline and text fills use the readable primary foreground in each theme, retaining that foreground during hover and active states. Their existing `--fd-button-outline-*` and `--fd-button-ghost-*` tokens remain the styling hooks.

Primary solid fill pairs the theme's primary 700–900 gradient shades with its existing on-brand foreground for readable labels in default, hover, active, and focus states. Toolbar and brand-action appearances share that pair. Global brand gradients and other button variants retain their own styling.

**Inputs**

- `type?: 'button' | 'submit' | 'reset'`
- `variant?: 'primary' | 'secondary' | 'danger' | 'info' | 'ghost' | 'outline'`
- `fill?: 'solid' | 'outline' | 'text' | 'ghost'`
- `appearance?: 'default' | 'toolbar' | 'toggle-icon' | 'tinted' | 'action-row' | 'inline-action' | 'remove-icon' | 'thumbnail' | 'ai-capture' | 'compact-action' | 'card-action' | 'dashed' | 'plain-icon' | 'muted-icon' | 'brand-action' | 'ai-action' | 'chip' | 'filter-chip'`
- `contentFeedback?: boolean` (default `false`) for secondary buttons
- `size?: 'xs' | 'sm' | 'md' | 'lg'`
- `icon?: string` (icon name)
- `iconSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'`
- `disabled?: boolean`
- `loading?: boolean`
- `fullWidth?: boolean`
- `stretchContent?: boolean` (stretch the projected label to the available content width, useful for rich action rows)
- `ariaLabel?: string`
- `ariaPressed?: boolean | null` (pressed state for toggle-style buttons)
- `ariaExpanded?: boolean | null` (expanded state on the native button for disclosure controls; omitted by default)
- `ariaControls?: string | null` (IDs of controlled regions)
- `ariaCurrent?: 'page' | 'step' | 'location' | 'date' | 'time' | 'true' | null`
- `ariaBusy?: boolean | null` (native busy state; `loading` also sets it to true)
- `ariaDescribedBy?: string | null` (description IDs, combined with a visible `fdUiHint`)

Use these inputs for native button semantics. Host `[attr.aria-*]` bindings describe the component wrapper.

Use `appearance="tinted"` for a text action with a subtle background. Use `appearance="action-row"` with `fill="text"`, `fullWidth` and `stretchContent` for a settings row. For an icon that switches views, use `appearance="toggle-icon"` with `variant="secondary"`, `fill="text"`, `ariaLabel` and `ariaPressed`. The pressed state controls the highlight.

Use `appearance="inline-action"` on a secondary text button to keep the surface clear when hovering or pressing. The label and icon share keyboard focus. Override `--fd-button-inline-color`, `--fd-button-inline-hover-color` and `--fd-button-inline-active-color` on the host when the action needs a distinct tone.

Use `appearance="remove-icon"` with `variant="danger"`, `fill="text"`, `icon="delete"` and a descriptive `ariaLabel`. Reserve a full touch target in the parent grid. Both inline and remove actions enable content feedback automatically.

Use `appearance="thumbnail"` with text fill inside a sized image cell. The native control fills the cell without moving on hover or press. Use `appearance="ai-capture"` with the secondary variant for camera and microphone controls. The microphone's `ariaPressed` switches its palette during recording. Keep icon-only actions accessible via `ariaLabel`.

Use `cardAction` for standard card buttons. Choose `outline` for initial actions or `tinted` for recurring actions. Both use a compact primary outline. The inline `primary` action is a small solid button. Use `primary` and `secondary` with `fullWidth` in paired columns for a 32px phone surface and 44px desktop control. Leave `appearance`, `size`, `variant` and `fill` to the preset. The existing button retains focus, loading and accessibility behavior.

Use `appearance="compact-action"` with solid or outline fill for actions in a tight row. Below 768px the visible solid surface starts at 32px for primary actions and 28px for secondary actions. Set `--fd-button-compact-padding-x` to adjust the horizontal inset of a solid, inline label without changing its touch target. Inline outline actions use `--fd-size-control-compact` (36px) including the border. Full-width and icon-only actions use `--fd-button-height` for their visible surface. The native button uses `--fd-button-touch-min-size` for its minimum height (44px by default). The stacked dashboard meal entry uses a 40px minimum for its secondary row. At 768px and above it uses the regular button appearance.

Use `contentFeedback` on secondary text actions such as History or on a secondary `compact-action`. Hover and press change the icon and label color while the surface stays still. Keyboard focus outlines the visible content. The native button retains its full touch target.

Use `appearance="filter-chip"` with `size="xs"` for removable active filters: accent pills with caption text and a 32px minimum touch target. Compact filter-summary reset actions use `size="sm"` and `--fd-button-touch-min-size: var(--fd-size-control-sm)` beside the heading. These dense secondary rows opt into compact targets; standard actions retain the default touch minimum.

**Methods**

- `focus()` focuses the native button after rendering; disabled and loading buttons remain unfocusable.
- `nativeControl()` returns the mounted native button for APIs such as dialog focus restoration. Call it after rendering.
- `ariaHasPopup` publishes `menu`, `listbox`, `tree`, `grid` or `dialog` on the native button. `fdUiMenuTrigger` uses `setMenuState(expanded)` to publish its menu semantics and expanded state on this same focusable control; passing `null` restores the explicit button inputs.
- `setHintDescription(id)` lets the hint directive add or remove its tooltip ID without replacing consumer descriptions.

### Cards

#### `fd-ui-card`

Use `fd-ui-card` for a padded container with a built-in header, a column of content and an optional footer.

**Inputs**

- `surface` defaults to `default`. Choose `widget` for the dashboard surface.
- `layout` defaults to `fill`, which uses the available height and distributes content vertically. Use `stack` for a content-sized card with items aligned to the top. Choose `frame` when the widget and its skeleton already supply their own surfaces and spacing. The frame adds no visible box.
- `density` controls spacing between sections and between content items. Choose `default`, `compact`, `relaxed` or `profile`.
- `title`, `meta` and `headerAlign` configure the built-in header. Set `headerAlign` to `start` or `center`.
- `appearance`, `tone`, `accent` and `subtle` customize the visual treatment.
- `loading` defaults to `idle`. Use `initial` or `refreshing` while a request is pending.
- `loadingFeedback` defaults to `local`. Choose `group` when the parent provides a single accessible loading indicator for a shared request.

**Content slots**

Place each slot on a direct child of `fd-ui-card`. Use static attributes. Angular projects the elements by selector, so the slots require no directive imports.

- `fdUiCardSlot="header"` supplies the full header. Omit `title`, `meta` and `fdUiCardActions` when using it.
- Children without a slot go into the card body in source order.
- Use `density="flush"` when the children provide their own spacing, for example a full-width banner followed by a padded form. The card keeps its surface and removes its own padding and gaps. Nested content inherits the normal theme values.
- `fdUiCardSlot="footer"` places the footer after the body. Add `fdUiCardFooter` to arrange its actions.

**CSS variables**

- `--fd-card-height`
- `--fd-card-content-width`
- `--fd-card-content-height`
- `--fd-card-content-justify`
- `--fd-card-density-default-padding-bottom`
- `--fd-card-density-compact-padding-bottom`
- `--fd-card-density-relaxed-padding-bottom`

**Loading an independent card**

Import `FdUiCardComponent`, `FdUiCardContentDirective`, `FdUiCardSkeletonDirective` and `fdUiCardLoading` from `fd-ui-kit`. Use a computed state for the active request. Keep the data and its identity in the feature. For example, a daily summary can use the following expression when `undefined` means no response for this date.

```ts
readonly loading = computed(() => fdUiCardLoading(this.pending(), this.currentDayResult() !== undefined));
```

```html
<fd-ui-card title="Today" [loading]="loading()">
    <ng-template fdUiCardSkeleton>
        <fd-skeleton width="60%" />
    </ng-template>
    <ng-template fdUiCardContent>
        <span>{{ summaryLabel() }}</span>
    </ng-template>
</fd-ui-card>
```

Use the client’s `SkeletonComponent` for `fd-skeleton` or provide your own inert shapes. Both templates must be direct children. Leave ready controls in the header or footer slots. Body templates, including nested components, are instantiated only when needed.

| Request | Current result | State        | What the user sees                         |
| ------- | -------------- | ------------ | ------------------------------------------ |
| Pending | Missing        | `initial`    | The card's own skeleton                    |
| Pending | Available      | `refreshing` | Existing body and a non-blocking spinner   |
| Settled | Any            | `idle`       | The feature's result, empty state or error |

An empty array, zero or an explicit empty result can all be valid data. A result for a different account, date or filter cannot. The card sets `aria-busy` and announces loading by default. Keep the same card mounted, retain the matching result during refresh and disable only actions that conflict with the request. Omit `loading` and both templates for static cards. See **Components / Card / Loading** in Storybook.

**Loading a group of cards**

The [dashboard widget frame](../../src/app/features/dashboard/pages/dashboard-sections/dashboard-block/dashboard-block.html) uses `layout="frame"` and `loadingFeedback="group"` for cards that share one request. Each card still marks itself busy and instantiates only the active body template. The dashboard announces initial loading once and shows one indicator on refresh. Keep the last result for the current day visible during refresh, including a saved empty result.

#### `fdUiCardSurface` (directive)

Use `FdUiCardSurfaceDirective` when a native element needs to own its grid or other layout. The directive applies only the background, border, shadow and corner radius. The element keeps its semantics. Supply padding and layout separately using shared tokens and utilities.

```html
<section fdUiCardSurface="widget">
    <div class="fd-grid fd-gap-card-content" style="padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x)">
        <fd-ui-card-heading title="Today's meals" [headingLevel]="2" />
        <span>Breakfast and lunch recorded</span>
    </div>
</section>
<article fdUiCardSurface>
    <fd-ui-card-heading title="Greek salad" [headingLevel]="2" />
</article>
```

#### `fdUiCardFooter` (directive)

Use on a native footer or action group in the card body. The directive preserves the element and its children. The client, admin and Storybook use the shared `actions.scss` stylesheet.

- The default and `start` wrap from the start edge. Use `end`, `between` or `stack` for other arrangements.
- `status` keeps an action beside the status text as the text wraps.
- `equal` creates two equal columns. Apply it to the corresponding skeleton as well.
- `fdUiCardDivider` adds a top divider and pins the row to the bottom of a flex column. Use `--fd-card-divider-gap`, `--fd-card-divider-border` and `--fd-actions-gap` with shared tokens for local density adjustments.

```html
<div fdUiCardFooter="equal" role="group" aria-label="Water portions">
    <fd-ui-button cardAction="primary" fullWidth>250 ml</fd-ui-button>
    <fd-ui-button cardAction="secondary" fullWidth>Custom</fd-ui-button>
</div>
```

#### `fdUiCardActions` (directive)

Use inside `fd-ui-card` for actions beside the built-in title and metadata.

#### Custom card headers and footers

The `WithSlots` story shows a widget with an interactive header and footer. Compare spacing using the `Densities` story and native containers using `NativeSurfaces`.

```html
<fd-ui-card surface="widget" layout="stack">
    <header fdUiCardSlot="header" fdUiCardHeader="actions">
        <fd-ui-card-heading
            title="Hydration"
            [headingLevel]="2"
            iconName="water_drop"
            iconTone="info"
            description="Today"
            helpText="Water recorded since midnight."
        />
        <fd-ui-button size="xs" fill="text" icon="history" (click)="openHistory()">History</fd-ui-button>
    </header>
    <strong>{{ water }} ml</strong>
    <span>Daily goal of 2,000 ml</span>
    <footer fdUiCardSlot="footer" fdUiCardFooter="end" fdUiCardDivider>
        <fd-ui-button cardAction="outline" (click)="addWater(250)">Add 250 ml</fd-ui-button>
    </footer>
</fd-ui-card>
```

- `fdUiCardHeader` keeps the original element. The default separates the title and end controls. Choose `start` for grouped content, `actions` for compact trailing controls, `inline` for nearby help and `stacked` for a two-line header.
- `fdUiCardTitle` styles a native heading. Use `<h2 fdUiCardTitle="icon"><fd-ui-icon name="insights" /> Trends</h2>` for inline icons.
- `fd-ui-card-heading` takes a required `title` and optional `headingLevel`, `description`, `helpText`, `iconName`, `iconLabel` and `iconTone`. Set the heading level for document navigation. With no level, the title is plain text. The icon is decorative, and help is a separate focusable button.

#### `fd-ui-entity-card`

Entity tile/card (e.g. product/recipe cards).

The thumbnail uses the supplied title as alternative text. Without a title it is decorative.

**Inputs**

- `fallbackImage?: string`

#### `fd-ui-entity-card-header` (directive)

Header slot for `fd-ui-entity-card`.

### Dialogs

`--fd-dialog-header-border` controls the header separator (default: `--fd-border-strong`). Set it to `var(--fd-border-none)` when content tabs already provide the separator.

#### `fd-ui-dialog`

Dialog wrapper used with `FdUiDialogService`.

`FdUiDialogService.closeAll()` synchronously destroys all open dialogs for application lifecycle cleanup. It closes without a result even when dismissal is locked; Escape, backdrop, and user close controls keep their ordinary dismissal policy.

Both applications install `provideFdUiDialogNavigation()` once at their composition root. It extends Angular's path location strategy so browser Back dismisses only the topmost service-opened dialog before Router or CDK receives navigation, keeping the current page and its route state. Nested dialogs close one at a time. Closing the final dialog through a button, Escape, backdrop, or `closeAll()` also removes its temporary history step. Forward does not reopen dismissed dialogs. Existing `disableClose` policies and pending-operation dismissal locks also block Back dismissal. This behavior applies at all viewport sizes and does not change the visible URL. Standalone consumers must install the same provider when using path-based routing. If the browser rejects the temporary history entry, the dialog stays available and its normal close actions still work.

Service-opened dialogs expose one dialog role on the CDK container. The wrapper associates that container with its visible heading, including an `h1`–`h6` or `[role="heading"]` inside a custom header. A supplied `title` provides the accessible name when a custom header has no heading. Explicit service `ariaLabel` and `ariaLabelledBy` values take precedence. Standalone wrappers retain their own dialog role and modal semantics. Supply a heading, title, or explicit service name for every dialog.

Use `[disableClose]="busy()"` to prevent Escape, backdrop clicks, and the built-in close button from dismissing a pending operation. The guard releases when the input becomes false or the wrapper is destroyed, preserving any `disableClose` policy set through the dialog service or ref. Explicit `dialogRef.close(result)` remains available for successful operations. `dismissible` controls visibility of the built-in close button.

On compact viewports, standard service-opened dialogs also show a decorative drag handle and support touch swipe-down dismissal. The handle/header can be dragged independently of content scroll. A gesture starting in content can dismiss only when all of its enclosing vertical scrollers are already at the top; an existing scroll gesture never becomes a dismissal mid-scroll. The sheet follows the finger, closes after a quarter-height drag or a deliberate fast flick, and returns to rest after a shorter drag. Interactive controls and `[data-fd-dialog-swipe-ignore]` regions keep their own touch interactions. Pending-operation locks, ref/service `disableClose`, and `closePredicate` apply to swipe dismissal. Desktop, fullscreen, custom `surface` layouts, and standalone wrappers do not enable swiping. Reduced motion skips the settling animation. Background pull-to-refresh is suppressed only while at least one dialog is open, then its previous policy is restored. See Behavior/Dialog swipe in Storybook.

**Inputs**

- `dismissible?: boolean`
- `disableClose?: boolean`
- `size?: 'sm' | 'md' | 'lg' | 'xl'`
- `bodyScrollInset?: 'default' | 'edge'`

**Slots**

- default `ng-content` for dialog body
- `[fdUiDialogFooter]` for action rows
- `[fdUiDialogHeader]` for a fully custom header that replaces the built-in `title/subtitle` block

**Service presets**

- `confirm` for short confirmations and destructive actions
- `form` for standard forms and settings flows
- `list` for dense selectable lists or notification feeds
- `detail` for rich detail overlays with emphasized presentation
- `fullscreen` for editors, selectors, and heavy workflows

`preset` is optional. If you omit it, `FdUiDialogService` uses the explicit `size` you pass; if `size` is also omitted, it falls back to `md`.

**Size guidance**

- `sm` for short confirmations and destructive actions
- `md` for standard forms and auth/settings flows
- `lg` for multi-step forms, richer detail dialogs, and AI flows
- `xl` for dense review, table-like, or multi-column dialog content

#### `fd-ui-dialog-shell`

Layout wrapper for dialog content.

`disableClose` forwards the same dismissal guard to its dialog wrapper.

**Inputs**

- `dismissible?: boolean`
- `disableClose?: boolean`
- `flush?: boolean`
- `size?: 'sm' | 'md' | 'lg' | 'xl'`
- `bodyScrollInset?: 'default' | 'edge'`

**Recommended usage**

- Use `title` and `subtitle` for standard dialogs.
- Use `[fdUiDialogFooter]` for footer actions.
- Use `[fdUiDialogHeader]` only when the header needs badges, counters, tabs, or richer composition than the standard heading block.
- The default body inset reserves scrollbar space consistently, so width-sensitive content cannot make the dialog alternate between scrolling and fitting.
- Use `bodyScrollInset="edge"` when the body scrollbar should sit flush against the dialog edge, such as list-heavy or feed-like dialogs.
- Both modes leave room for focus rings on either side of full-width controls. Forms can use the full body width without extra padding.

**Dialog Token Policy**

- Dialog surfaces, borders, text, and state colors should use semantic tokens such as `--fd-color-dialog-surface`, `--fd-color-surface-raised`, `--fd-color-text`, `--fd-color-text-muted`, `--fd-color-danger`, and `--fd-color-border-strong`.
- Dialog radii should use semantic radius tokens such as `--fd-radius-dialog`, `--fd-radius-panel`, `--fd-radius-card`, `--fd-radius-input`, and `--fd-radius-button`.
- Dialog typography should use semantic text tokens such as `--fd-text-section-title-*`, `--fd-text-card-title-*`, `--fd-text-body-*`, `--fd-text-body-sm-*`, `--fd-text-helper-*`, and `--fd-text-action-*`.
- Allowed local exceptions: `999px` pill/circle radii, `0` radius for fullscreen or edge-attached layouts, explicit icon sizes, and illustrative preview palettes that intentionally demonstrate theme or style variants.

#### `fd-ui-confirm-dialog`

Standard confirm dialog (uses dialog service).

### Form helpers

#### `fd-ui-form-error`

Displays a form-level message as an alert. Pass a translation key or localized text through `error` and optional interpolation values through `context`.

Signal Forms controls resolve interaction state from their bound `FormField`.
After a form reset, a local blur flag must not keep required-field errors visible,
including when blur and reset occur before the next render. Standalone controls
retain their own interaction state. Explicit `error` messages retain precedence.

### Selection

#### `fd-ui-checkbox`

Checkbox with label, hint, and inline validation error. Pass the translated error
through `error` so the component owns its spacing, as with `fd-ui-input`, instead
of adding a separate `fd-ui-form-error` beside the checkbox. An error replaces the
hint and is associated with the native checkbox through `aria-describedby` and
`aria-invalid`.

The native checked state follows the `checked` model, including external form
updates when editing another record or resetting a form.

**Inputs**

- `label?: string`
- `hint?: string`
- `error?: string | null`
- `disabled?: boolean`
- `checked?: boolean` (model)
- `touched?: boolean` (model)

#### `fd-ui-radio-group`

Radio group for a list of options.

**Inputs**

- `label?: string`
- `hint?: string`
- `error?: string | null`
- `required?: boolean`
- `orientation?: 'vertical' | 'horizontal'`
- `options?: FdUiRadioOption<T>[]`

**Types**

```ts
export interface FdUiRadioOption<T = unknown> {
    label: string;
    value: T;
    description?: string;
}
```

#### `fd-ui-segmented-toggle`

Segmented toggle control.

**Inputs**

- `options?: FdUiSegmentedToggleOption[]`
- `selectedValue: string`
- `ariaLabel?: string | null`
- `appearance?: 'default' | 'soft'`
- `size?: 'compact' | 'sm' | 'md'` (`compact` is a 32px secondary control for short chart-period choices. On touch screens below 768px in `fd-compact-cards`, each option has a minimum height of 44px)
- `fullWidth?: boolean`
- `fitContent?: boolean` (sizes the host to its segments for compact inline compositions)
- `shrinkItems?: boolean`

On a compact soft toggle, the host class `fd-ui-segmented-toggle-host--compact-surface` keeps the buttons at least 44px high below 768px. The visible track starts at 32px and the selected surface at 28px. The dashboard uses this for its three-day and seven-day choices. For compact soft toggles on touch screens of any width, including tablets, use `fd-ui-segmented-toggle-host--compact-touch` instead. It keeps the same compact surfaces and 44px targets while preserving the standard compact layout for mouse input.

Set `--fd-segmented-toggle-surface-lift` on the host to move the track, selection and labels up together within the buttons. The default is zero. Keep the lift within the transparent inset so the whole surface stays inside the target.

Options can include an `icon` name alongside the label. The decorative icon hides when the control is 34rem wide or narrower.

Supply `FdUiSegmentedToggleOption<Value>[]` with a string literal union to carry that union through the selected value and selection event.

Use `selectedValueChange` to change a selection. The separate `optionReselected` event lets a consumer reopen an editor such as a custom date range when the active segment is pressed again. Use `--fd-segmented-toggle-padding-inline` to adjust the standard horizontal padding for longer labels.

Tab reaches the selected option, or the first option when no value matches. Arrow keys move focus and selection through the group and wrap at both ends.

`compact` with `fullWidth` uses caption text and tighter horizontal spacing for dense chart metric rows. Choices share the available width and can wrap their labels when text is enlarged.

#### `fd-ui-chip-select`

Compact multi-select chip group for filters, tags, and symptom pickers.

**Inputs**

- `options?: FdUiChipSelectOption[]`
- `selectedValues?: string[]`
- `ariaLabel?: string | null`
- `size?: 'sm' | 'md'`

**Types**

```ts
export interface FdUiChipSelectOption {
    value: string;
    label: string;
    disabled?: boolean;
    ariaLabel?: string | null;
    hint?: string | null;
}
```

#### `fd-ui-emoji-picker`

Compact emoji-based single-choice picker.

**Inputs**

- `options?: FdUiEmojiPickerOption<Value>[]`
- `selectedValue?: Value | null` (model with `selectedValueChange`)
- `ariaLabel?: string | null`
- `size?: 'sm' | 'md'`
- `fullWidth?: boolean`
- `showLabels?: boolean`
- `showDescriptions?: boolean`

`Value` is inferred from the option values and selected model. It can be numeric, textual, or their union.

Arrow keys move focus and selection, skip disabled options, and wrap at both ends. Home and End select the first and last enabled options.

**Outputs**

- `optionSelected: FdUiEmojiPickerOption<Value>` emits the accepted option after the model updates. Pointer and keyboard selection both emit this event. Disabled options, repeat selections, and changes supplied by the parent do not emit it.

**Types**

```ts
export interface FdUiEmojiPickerOption<T extends string | number = string | number> {
    value: T;
    emoji: string;
    label?: string;
    description?: string;
    ariaLabel?: string;
    hint?: string;
    disabled?: boolean;
}
```

#### `fd-ui-switch`

Compact boolean switch for settings and permission rows.

**Inputs**

- `checked?: boolean`
- `disabled?: boolean`
- `ariaLabel?: string`
- `label?: string` adds visible text inside the button and sets its accessible name unless `ariaLabel` is supplied. The labeled target is at least 40px high and inherits the surrounding typography.
- `onLabel?: string`
- `offLabel?: string`
- `showStateLabel?: boolean`

### Navigation / UX

#### Shared interaction directives

Import these directives from `fd-ui-kit` (or their public `fd-ui-kit/interaction/...` entry).

- `fdUiActivate` adds click, Enter and Space activation to a non-native control and emits `fdUiActivated: Event`. It supplies `role="button"` and `tabindex="0"`; `fdUiActivateDisabled` disables activation and removes the control from the tab sequence. Set `[fdUiActivateRole]="null"` on table rows to preserve table semantics. Repeated/modified key presses and clicks on nested native controls are ignored. Prefer native buttons and links when their markup fits.
- `fdUiStopActivation` stops click, Enter and Space propagation from a nested action without preventing the native action. `fdUiStopActivationKeyboardOnly` preserves click bubbling, for example for a native overlay button that activates its parent.
- `fdUiFocusWhen` focuses once after rendering when its boolean request becomes true and emits `fdUiFocused` only after focus succeeds. It uses the public `focus()` contract on `fd-ui-button`, `fd-ui-input` and `fd-ui-textarea`, and retries on subsequent renders while a control is disabled/loading, inside a disabled fieldset or detached from the document. Detaching a portal rearms the request for its next opening. Native elements can opt into select-all with `fdUiFocusSelect`. Reset the request to false before requesting focus again. Choosing which row or field receives focus remains the consumer's responsibility.
- `fdUiPreventUnload` accepts a boolean dirty flag and requests the browser's standard close/reload confirmation only while true. It releases its listener after saving or destruction and skips SSR. Route guards, saving and discard decisions remain in the owning application.

See **Behavior/Interactions** in Storybook for keyboard, nested-action, focus and unload examples.

`createImageFailureState(source)` is a signal helper for current image URLs. Its readonly `unavailable` set and `markFailed(url)` preserve failures across unrelated updates, reset when sources change, and ignore errors from replaced URLs. Consumers retain their own image layout, placeholder and collage selection rules.

`fd-ui-input.focus()` focuses its native input after rendering when enabled; its existing `selectOnFocus` option also applies.

#### `fdUiHint`

Keyboard focus on a nested native control (for example inside `fd-ui-button`) also shows the hint; mouse focus does not.

Tooltip directive for short helper text attached to an existing element.

The pointer follows the center of the trigger. Set `fdUiHintAnchor="content"` on a text button to align the pointer with its visible icon or label. The full button still handles taps, focus and the accessible description. When the tooltip flips or shifts to stay on screen, the pointer follows the new edge and stays clear of the rounded corners.

In the client, use the `fd-help-button` utility on a secondary text `fd-ui-button` dedicated to help. Use its icon or wrap the visible legend in `fd-help-button__label`. Hover and press change the foreground color. Keyboard focus outlines the icon or legend while preserving the full button target.

Visible hints react to text, HTML, template context and position changes. Disabling the hint or clearing its content closes it and cancels pending display. On `fd-ui-button`, the tooltip description is published on the native button and combined with `ariaDescribedBy`.

Use for:

- icon-only buttons;
- compact toolbar actions;
- short labels for ambiguous controls.

Do not use for long or interactive content. Prefer a popover or inline help for those cases.

**Inputs**

- `fdUiHint: string | TemplateRef | null`
- `fdUiHintToggleOnClick?: boolean` (default `false`). Enable on a dedicated trigger to show the hint on tap. Tap again, tap elsewhere or press Escape to dismiss.
- `fdUiHintHtml?: boolean`
- `fdUiHintContext?: Record<string, unknown> | null`
- `fdUiHintShowDelay?: number` (default `500`)
- `fdUiHintFocusShowDelay?: number` default `0`
- `fdUiHintHideDelay?: number` (default `0`)
- `fdUiHintPosition?: 'top' | 'bottom' | 'left' | 'right'` (default `bottom`)
- `fdUiHintAnchor?: 'trigger' | 'content'` (default `trigger`). Content anchoring applies to `fd-ui-button`.
- `fdUiHintDisabled?: boolean`

#### `fd-ui-tabs`

Named horizontal tabs. Set `ariaLabel` or `ariaLabelledBy`. In the default `mode="tabs"`, render a panel for each value with `role="tabpanel"`, `[id]="tabSet.panelIds().get(value)"` and `[attr.aria-labelledby]="tabSet.tabIds().get(value)"`; hide inactive panels. Use a template reference (`#tabSet`) to read these computed IDs. TypeScript callers can also use `tabId(value)` and `panelId(value)` for values outside the current tabs. Give a panel `tabindex="0"` when its first meaningful content is not focusable. Left/Right, Home/End select and focus tabs; Up/Down retain browser scrolling.

Use `mode="selection"` for filters that update the same content: named groups of native pressed buttons, each in the tab order. Use `mode="navigation"` for route choices: values are Angular route links and the selected route receives `aria-current="page"`.

A tab option can display a numeric `badge`. Supply a localized `badgeLabel` when the count needs context in the accessible name.

#### `fd-ui-pagination`

Pagination control.

**Inputs**

- `length?: number`
- `pageSize?: number`
- `pageIndex?: number`

### Misc

Text inputs, textareas and autocomplete accept `enterKeyHint` (`enter`, `done`, `go`, `next`, `previous`, `search`, `send`). This forwards the native keyboard hint without changing Enter behavior; search appearance defaults to `search`. Choose a hint according to the form action, preserving newlines in multiline fields.

With a coarse pointer, standard buttons provide a 44px minimum target using `--fd-size-control-touch`. Field surfaces, suffix controls, checkbox labels, tabs, segmented choices and menu options retain their 48px target height using `--fd-size-control-lg`. Compact chart-period segments on phone cards use the 44px touch target. Compact desktop sizing remains available. Dense calendar/chart geometry and explicitly compact secondary rows are reviewed separately. Editable input typography stays at least the body size.

Shared loaders, busy buttons, top loading bars and application skeletons honor `prefers-reduced-motion: reduce` with a static indicator. Loading state and accessible naming remain available.

`(fdUiTextEnter)="submit()"` replaces custom `(keydown.enter)` text submission. Import `FdUiTextEnterDirective`; it prevents ordinary Enter's default action and emits once, but leaves composing Enter and the documented IME `keyCode=229` fallback untouched. Editable comboboxes can use `fdUiIsComposing(event)` before handling candidate navigation. Keep native form submission for ordinary forms and native keyboard activation for buttons.

#### `fd-ui-accent-surface`

Toned surface container.

**Inputs**

- `active?: boolean`
- `tinted?: boolean`

#### `fd-ui-satiety-scale`

Hunger/satiety scale widget.

**Inputs**

- `required?: boolean`

#### `fd-ui-inline-alert`

Inline alert/banner for actionable warnings, info states, or success notices.

The dismiss button uses the localized `COMMON.CLOSE_NOTIFICATION` accessible name. Standalone hosts without a translation provider use “Close notification”.

Set `--fd-inline-alert-icon-background: transparent` for a bare severity icon on an existing status surface. The default keeps the tinted icon tile.

Messages and native text actions use the semantic text color for readable contrast in every theme. Action styles inherit the alert surface and spacing without resetting its host variables. Primary and secondary actions remain named native buttons with visible keyboard focus; severity accents belong to the alert icon and surface.

**Inputs**

- `appearance?: 'alert' | 'notice'`
- `severity?: 'info' | 'warning' | 'success' | 'danger'`
- `title?: string`
- `message?: string`
- `primaryActionLabel?: string | null`
- `secondaryActionLabel?: string | null`
- `dismissible?: boolean`

**Outputs**

- `primaryAction`
- `secondaryAction`
- `dismiss`

#### `fd-ui-status-badge`

Compact neutral status badge for short async-state labels such as saved, syncing, pending, or failed.

**Inputs**

- `tone?: 'muted' | 'success' | 'warning' | 'danger'`

#### `fd-ui-empty-state`

Use an empty state when a section has no data or a card needs initial setup. Keep the card heading and any footer shared with the populated state in the parent.

**Inputs**

- `appearance?: 'default' | 'compact' | 'card'` selects a centered state, compact inset or illustrated card body.
- `title?: string | null` and `message?: string` are optional. Omit either to remove its line.
- `icon?: string | null` defaults to `inventory_2`. Pass `null` to omit the icon.
- `caption?: boolean` uses the caption text style for the message.
- `inlineAction?: boolean` opts a card into side-by-side placement at viewport widths of at least 768px when its nearest inline-size container is at least 38rem wide. Otherwise the action sits below the content at the end of the row.

**Projected content**

Place each marker on a direct child. Use `fdUiEmptyIllustration` for custom artwork in place of the default icon. Give decorative images an empty `alt` attribute. Use `fdUiEmptyAction` for an existing button or its loading placeholder. The caller owns the button's label, click handler and disabled state.

For a loading card, keep the translated title and message in the same layout and project the text skeleton with `fdUiEmptyPlaceholder`. This lets the copy determine the reserved height as the available width and language change. Hide the loading card from assistive technology and use a non-interactive action placeholder.

```html
<fd-ui-empty-state appearance="card" inlineAction title="First measurement" message="Record your weight to follow changes over time.">
    <img fdUiEmptyIllustration src="/assets/images/weight-history/scale.svg" alt="" style="width: var(--fd-size-icon-empty)" />
    <fd-ui-button fdUiEmptyAction cardAction="outline" icon="add" iconSize="sm" (click)="openEntry()">Add measurement</fd-ui-button>
</fd-ui-empty-state>
```

#### `fd-ui-section-state`

Reusable section wrapper for `content`, `loading`, `empty`, and `error` states inside cards, settings blocks, and dashboard widgets.

**Inputs**

- `state?: 'content' | 'loading' | 'empty' | 'error'`
- `appearance?: 'default' | 'compact'`
- `loadingLabel?: string | null`
- `emptyTitle?: string | null`
- `emptyMessage?: string`
- `emptyIcon?: string`
- `errorTitle?: string`
- `errorMessage?: string`
- `errorIcon?: string`
- `retryLabel?: string | null`

**Outputs**

- `retry`

#### `fd-ui-sidebar`

The sidebar exposes one navigation landmark named by `brandTitle`. Its visual sections group links inside that landmark, so unnamed sections do not create duplicate navigation landmarks.

Route items can supply `activeMatchOptions` for Angular's active-link comparison. A report link can match its path exactly while ignoring filter query parameters.

#### `fd-ui-dropdown`

Use a dropdown for custom interactive content such as a search field and results. Render it with `@if` while open, pass the native trigger as `[origin]`, and give the panel a localized `ariaLabel`. The panel matches the trigger width and can open above or below it.

Set `aria-haspopup="dialog"` and `aria-expanded` on the trigger. Handle `(dismissed)` by closing the panel. Escape restores trigger focus. Clicking outside leaves the clicked control available. The consumer handles initial focus, selection and returning focus after a choice. See **Components/Dropdown/CitySearch**.

#### `fd-ui-menu`, `fd-ui-menu-item`, `fd-ui-menu-trigger`, `fd-ui-menu-divider`

Tab and Shift+Tab dismiss the portal and let the browser continue from the native trigger in document order. Escape and item selection return focus to that trigger. A projected search field can use `fdUiFocusWhen` to focus after attachment on each opening; see **Components/Menu/WithSearch**.

Use `<fd-ui-menu-item variant="danger">` for destructive actions such as deleting a photo. Its text and projected icon share the themed danger color. The default variant uses the standard text color.

Menu, select, autocomplete, calendar, time and week popups use `--fd-surface-popover-border` and `--fd-surface-popover-shadow` to separate the panel from the underlying card. Menu items retain full touch targets on coarse pointers.

Triggers support native buttons and `fd-ui-button`. Escape and item selection restore focus to the trigger's native button. Tab closes the menu without restoring focus. Arrow keys, Home, and End focus enabled menu items and skip disabled items.

`FdUiMenuTriggerDirective` exposes `isOpen()`, `open('first' | 'last' | 'none')` and `close(restoreFocus = true)` for container orchestration. `open('none')` reveals a menu without moving focus, allowing a guided tour to retain its own focus navigation. Use `close(false)` when the caller owns focus restoration.

`fdUiMenuAlign="end"` anchors the menu's trailing edge to its trigger, keeping right-aligned header menus inside narrow viewports as their translated content renders. The default is `start`.

#### `fd-ui-loader`

Loading indicator.

#### `fd-ui-top-loader`

Global top-edge loading bar for long-running background requests.

**Inputs**

- `visible?: boolean`

#### `fd-ui-toast-host`

Mount one host near the app root and pass a translated `closeLabel` for the
dismiss button. The compact surface follows the active palette and Classic or
Modern corner radii. Short messages fit on one line and longer messages wrap.
Toasts stack at the bottom end of a wide viewport by default. At 768 px or
less they appear centered, one at a time in arrival order. Only the visible
toast counts down. Pages with bottom navigation reserve space above it via
`--fd-space-toast-viewport-bottom-tablet`. Other pages use the default inset.

The ring around the close button shows the remaining display time. Hover,
hold or focus a toast to pause the countdown. Swipe horizontally or use the
close button to dismiss without invoking its action. Persistent messages
have no countdown. Try the theme and style controls in Storybook
`Feedback/Toast`. Use the Queue story at different widths to compare layouts.

#### `fd-ui-toast` (service)

Use `FdUiToastService` to show short, translated messages. The appearance
determines the default icon. Pass `icon` for a specific context such as
`water_drop` for water entries. A positive `duration` sets the display time
in milliseconds. Set `duration: 0` for a persistent notification.

Use `messageLines: 2` to limit a message containing a long item name to two
visible lines. Put the outcome first so it remains visible. The action stays
available and screen readers receive the full message. Omit `messageLines`
to let the message wrap freely.

For a temporary undo action, pass a translated `action` and `duration` (for
example, 8000 ms), then subscribe to the returned reference's `onAction()`.
Bind the action to the completed operation's identity. Dismiss the old reference
before replacing an actionable notification, and dismiss it when its owning
screen or context changes. Action buttons support keyboard focus and touch.
Dismissed notifications cannot trigger actions during their exit animation.

For a recoverable error, pass a short message to `error()` and optional
translated `detail`. The message toggles the explanation without triggering
the separate action. Errors with an action stay visible by default. Offer
Retry only when repeating the operation is safe.

Pass `progress: { value, max, label }` to add an accessible progress bar below
the message. Keep the actual values in the message too, including values above
the goal. Use a positive `max` and a translated accessible `label`.
Use `key` to update one notification across a completed action and its refreshed
progress instead of stacking both messages. Later confirmations preserve already
loaded progress so response order cannot hide it.

**Methods**

- `open(message, options?)`
- `success(message, options?)`
- `error(message, options?)`
- `info(message, options?)`
- `dismissAll()`

**Usage guide**

- Use `success()` for completed actions such as saving or deleting an entry on the current screen.
- Use `info()` for neutral feedback about scheduled work, synchronization or capability status.
- Use `error()` for short recoverable failures. Keep optional details concise.
- Use inline validation, a banner or a dialog for field corrections and complex recovery steps.
- Do not show a toast when the updated UI already makes the result obvious.

---

## Conventions

- Prefer `fd-ui-*` components over Angular Material inputs directly.
- App and admin code should import UI primitives from `fd-ui-kit` or `fd-ui-kit/...`, not from `projects/fd-ui-kit/src/lib/**`.
- Keep labels short and in Title Case (or per i18n).
- Use `error` to display validation messages (no inline HTML errors).
- For new components, add them to `projects/fd-ui-kit/src/lib/index.ts` so they are available via the `fd-ui-kit` barrel.

## Where to add new components

Place new UI kit components under:
`FoodDiary.Web.Client/projects/fd-ui-kit/src/lib/<component-name>/`

Update exports in:

- `FoodDiary.Web.Client/projects/fd-ui-kit/src/lib/index.ts`

If the component should be available via `FdUiKitModule`, add it to:

- `FoodDiary.Web.Client/projects/fd-ui-kit/src/lib/fd-ui-kit.module.ts`

Standard card surfaces use the shared `--fd-bg-card-surface` token: a subtle theme-aware neutral highlight over `--fd-bg-surface`. Explicit editor and gradient tones retain their dedicated backgrounds.

`fd-ui-button` supports `appearance="muted-icon"` for quiet row actions. It uses muted text at rest, normal text on hover/keyboard focus, and danger color for destructive actions on hover/keyboard focus. Supply `ariaLabel` for icon-only buttons.

### Measurement form options

`fd-ui-input` supports `suffixText` for noninteractive units, `inputMode` for the mobile keyboard, and opt-in `selectOnFocus` for text inputs. Use `type="text" inputMode="decimal"` when comma decimals must remain intact; validation and canonical conversion belong to the form. The unit participates in `aria-describedby` alongside any error.

Both `fd-ui-input` and `fd-ui-date-input` accept `showRequiredIndicator` (default `true`). Setting it to `false` hides only the asterisk; native required/ARIA semantics remain intact. See the Input/Measurement story. Dialog close buttons use the compact control size, button radius, secondary text-button colors and shared keyboard focus ring, matching custom dialog header actions without a permanent filled circle.

## Image preview gallery

`FdUiImagePreviewDialogComponent` uses the standard dialog header and close action.
An `imageUrl` displays a single original. When only `collageImages` is supplied,
images appear individually with large previous/next controls beside the original,
selectable thumbnails below it (the selected thumbnail is highlighted), an announced position,
Left/Right keyboard navigation and horizontal swipe. Blank URLs are ignored;
vertical gestures and pinch zoom are reserved for the browser.
With zero or one image, both arrows and thumbnails are hidden. Thumbnail buttons
use native button pressed-state semantics; the kit has no standalone thumbnail primitive.

`FdUiInputComponent.floatLabel`: `auto` (default) floats the label on focus or when filled; `always` keeps the label above the field and shows its placeholder while empty, without changing the form value.

`fd-ui-textarea` supports opt-in `[autosize]="true"`. It grows and shrinks with content, including programmatic updates, using `rows` as its minimum height. The default remains a manually resizable textarea.

For numeric forms, `fd-ui-input type="number" [localizedNumber]="true"` accepts comma and dot decimals using a text input with decimal keyboard. It emits numbers, null for empty input and NaN for invalid input; consumers must validate finite values. The default native number input is unchanged. Set `[preserveInvalidNumberDraft]="true"` on a native number input to retain its last valid model value on browser `badInput`. Subscribe to `nativeNumberDraftInvalidChange` to report validity and prevent submission while the draft is invalid. An intentional empty value still emits null. Call `resetNativeNumberDraft()` when discarding the draft.

The image preview dialog accepts an optional zero-based `initialIndex` for opening a selected original without changing the cover. Invalid indices fall back to the first image.

`fdUiHintToggleOnClick` opts an informational hint into tap/click toggling (default false). Use it on help buttons for touch access; ordinary action hints still dismiss on click.

`fd-ui-input` supports `controlReadonly` for read-only presentation when used with Signal Forms `formField`, which owns the `readonly` binding.

Signal Forms controls expose a `touch` output when an interaction finishes, in addition to the existing `touched` model. This lets `formField` mark the bound field as touched and display validation errors after blur or selection. Updating the control's `touched` model alone does not notify Signal Forms.

Textarea supports `[stretch]="true"` to fill an available flex/grid height (for example, beside an image gallery). Its default row-based sizing is unchanged.

`fd-ui-textarea.focus()` focuses its native textarea after rendering when enabled. Consumers can use `fdUiFocusWhen` for a focus request after a conditional control renders.

## fd-ui-autocomplete

`fd-ui-autocomplete` accepts `suffixIcon` (default `search`); use `expand_more` for searchable category pickers. Existing clear and keyboard behavior is unchanged.

`showClear` (default `true`) controls the autocomplete clear action.

Opening the menu activates an exact matching selected value, with the first option as a fallback for unmatched input. When suggestions change while the menu is open, the first available option becomes active for keyboard selection. Repeated arrow keys continue through the options, keeping the active option in view. Enter with a visible empty-state popup keeps the value unchanged and prevents submitting the enclosing form; when the empty popup is hidden, Enter remains available to the form.

### Manual calendar date entry

In manual mode the label stays above the field, including when empty, so it does not overlap the browser's date entry pattern.

`fd-ui-date-input` accepts `allowManualInput` (default `false`). Set it for distant dates such as birth dates. It uses the native date field for direct keyboard entry and validates min/max before emitting an ISO calendar date; the calendar button remains available. Set `manualInputFormat="localized"` to use an editable text field formatted by the application language (for example `DD.MM.YYYY` in Russian and `MM/DD/YYYY` in English), with a single custom calendar button. Invalid calendar dates and min/max violations retain the last valid model value. The default `manualInputFormat="native"` preserves the native date field and its browser semantics, while the calendar button announces the custom popup and its expanded state. The default read-only text field exposes the combobox role. Invalid manual input retains the previous value and emits `manualInputInvalidChange: true`; consumers must use this state to block submission. Correcting or clearing the input emits `false`, and intentional clearing emits a `null` value. The Signal Forms `reset()` control hook clears the invalid draft and restores the model value, including when that value has not changed. Use `latestDate` for an upper bound and `earliestDate` for a lower bound alongside Signal Forms, where `max` and `min` are owned by the field binding. `invalidDateLabel` supplies the localized message for an invalid manual date. Date input and calendar use the current translation language unless a calendar locale is explicitly provided.
