# Frontend ESLint

Run commands from `FoodDiary.Web.Client`. Also follow the frontend guide in `../AGENTS.md`.

## Where changes belong

- `../eslint.config.js` composes the ordered flat config. Keep the default export an array. Later blocks can replace earlier options, including arrays such as `no-restricted-syntax`.
- `scopes.js` owns the client root, shared file globs and exclusions. Keep `tsconfigRootDir` at the client root. Check runtime, Vitest, stories, E2E, SDK and tooling paths separately when changing file patterns.
- `configs/` groups settings by concern. Use an existing ESLint or plugin rule when it expresses the requirement. Set its options in the narrowest applicable block.
- `architecture/` owns dependency boundaries and import restrictions. Use `restrictImports` with a distinct scope ID for each independent restriction so overlapping scopes stay active.
- `plugins.js` registers plugins and maps stable local rule IDs to implementations. Script and Angular template rules have separate registries.
- `rules/<area>/<rule-id>.js` exports one local rule as its default export. Keep helpers private unless multiple rules need them. Shared helpers live in `utils/`.
- `tests/<area>/*.test.mjs` contains rule and configuration tests. The tooling command discovers these automatically.

## Adding or changing a check

1. Reproduce a concrete violation and a nearby valid example. Check existing plugins and tests before adding a local rule.
2. Keep application methods out of template bindings. Resolve declarations for callable values. Preserve Angular signals, Signal Forms, event handlers and tracking expressions. Keep `@angular-eslint/template/no-call-expression` off.
3. For a local check, register its implementation and enable `local/<rule-id>` in the relevant scope. Keep exceptions narrow and document why each is needed.
4. Test both accepted and rejected examples, including the reported position and fix when applicable. Use `ESLint.calculateConfigForFile()` for checks involving overrides or exclusions.
5. When moving configuration, compare effective rules, options, parsers, plugins and ignored paths before and after. Check client, admin and library files, plus tests and tooling.

## Verification

- Run the focused suite with `node --test eslint/tests/<area>/<name>.test.mjs` and the full rule suite with `npm run test:tooling`.
- Run `node scripts/verify-template-lint.mjs` for template or Angular changes and `npm run check:import-boundaries` for scope or boundary changes.
- Run `npm run lint` and finish with `npm run verify` for workspace-wide changes.
