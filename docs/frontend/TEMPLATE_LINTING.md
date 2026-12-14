# Angular template linting

`npm run lint` first checks that the configured Angular template rules actually
report a known-invalid template. Separate bundled compiler instances can cause
rules that use `instanceof` to silently miss parser nodes; a successful lint run
must not depend on that installation accident.

Every template has a cyclomatic complexity limit of five. The lint probe
checks that the installed parser and rule count Angular control flow correctly.
Move independently useful sections into components and derive display values
in computed signals. Keep signal reads, tracking expressions and event handlers
in the template. Use typed template references, built-in uppercase pipes,
template literals and simple expressions.

For translated labels, use the translate pipe or derive the text from the
active language. The local `no-translated-signal-snapshot` rule catches direct
writes of `TranslateService.instant()` results into signals. Check that switching
languages updates labels on the same page.
