# Temporary dependency constraints

## NuGet Microsoft.Bcl.Cryptography minimum

Reviewed on 2026-12-10. IdentityModel 8.23.0 and the available 8.25.0 parent
release still request Microsoft.Bcl.Cryptography 10.0.2. The central version and explicit references at the existing consumption
boundaries select the patched 10.0.16. This retains the master branch correction
without enabling repository-wide transitive pinning. The prior version blocks ordinary
restore with NU1903 for
[GHSA-jhxf-6qff-p2jg](https://github.com/advisories/GHSA-jhxf-6qff-p2jg).

Remove this pin when supported IdentityModel parents resolve a patched version
without it. Verify the complete locked dependency graph and authentication tests
before removing it. This package correction does not certify the separately
installed .NET runtime or container base images.

## Removed mobile Capacitor CLI tar override

Removed on 2026-12-30. [Capacitor CLI 8.7.1](https://github.com/ionic-team/capacitor/releases/tag/8.7.1)
adopted `tar ^8.0.2`. The updated CLI 8.7.2 resolves `tar 8.2.3` in both the
retained lockfile and a fresh installation. The previous override forced
`8.1.2`, affected by [entry buffer disclosure](https://github.com/advisories/GHSA-q6pp-gp3x-fc7h)
and [symlink handling on Linux and macOS](https://github.com/advisories/GHSA-4fq2-59rh-c7cw).

The CLI extracts its bundled templates. Both tar versions produced identical
paths and contents for all five archives on Windows. SwiftPM setup completed,
and Android sync with the same web bundle produced identical files under both
CLI versions. The native Android and core packages remain at 8.4.3.

## Web npm minimatch override

Reviewed on 2026-12-30. The web workspace overrides `minimatch` to `11.0.31`.
The previous `11.0.10` pin is affected by [excessive CPU use when compiling
patterns](https://github.com/advisories/GHSA-p9q2-3w37-w9wr), fixed in
`11.0.25`. Mobile resolves `11.0.31` through `glob 15.0.20` without an override.

A fresh web resolution without the override installed three nested copies of
`10.2.6`, affected by [pattern amplification](https://github.com/advisories/GHSA-g3hv-75wg-m249).
`ng-morph 5.0.2` requires that exact version, `multimatch 8.0.0` requests
`^10.2.2`, and `@ts-morph/common 0.28.1` requests `^10.0.1`. ESLint, its
config array, TypeScript parser, SonarJS and Unicorn already accept 11.0.31.
These tools process development inputs. No application endpoint supplying
user patterns to these consumers was identified.

Remove the override after every affected parent supports a patched matcher in
a fresh resolution without it. Recheck all nested copies and the web npm audit.
Verify bounded preprocessing in CommonJS and ESM, ordinary and Windows/partial
matching, actual ESLint/import-boundary and ng-morph consumers, and web builds.

## Removed mobile glob override

Removed on 2026-12-01 after updating `rimraf` to `6.1.4` within Capacitor
CLI's existing `^6.0.1` range. On 2026-12-31, updating the lockfile to
`rimraf 6.1.7` brought `glob 15.0.20` through its declared `^15.0.19` range.
This addresses [absolute ignore patterns](https://github.com/advisories/GHSA-c2rc-mfgr-7g6v),
[brace handling in the bundled build](https://github.com/advisories/GHSA-hp5p-9wvv-f553)
and [escaping child paths](https://github.com/advisories/GHSA-ph72-6qx5-m2gq).
Android sync produced identical files from the same web bundle.
The previous `glob 14.0.3` pin addressed
[GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4)
while rimraf still requested glob 13. Keep the resolved glob version patched
for [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c).

## Angular build Vite override

Reviewed on 2026-12-21. The web workspace's scoped `@angular/build` override
uses `$vite` to share the direct `vite ^8.4.4` dependency, locked to 8.4.4.
It originally replaced a vulnerable nested Vite 8.3.0. A fresh resolution
without the override now installs `@angular/build 22.3.2` with its own exact
Vite 8.3.8 alongside the top-level Vite 8.4.x. Both copies passed npm audit.
Removing the override still requires the Angular and Storybook compatibility
checks below.

TechRadar has a separate lockfile. Its direct Vite dependency moved from
8.2.4 to `^8.4.4` (locked to 8.4.4) to address the
[development server vulnerability](https://github.com/advisories/GHSA-p4f5-76q4-ffq7).
No TechRadar override is required.

The affected Vite versions bundle vulnerable development-server code:

- Editor launch on Windows and WSL:
  [existence-check bypass](https://github.com/advisories/GHSA-587h-7wmj-h5pm),
  [Windows percent expansion](https://github.com/advisories/GHSA-698v-4r3x-3vcv),
  and [editor argument injection](https://github.com/advisories/GHSA-r825-w8mm-5pxw).
- [Custom HTML transform script injection](https://github.com/advisories/GHSA-9jrq-w75r-8gcw),
  [non-Windows filesystem allow bypass](https://github.com/advisories/GHSA-rq7h-c2jc-7f22),
  and [denied-file WASM error disclosure](https://github.com/advisories/GHSA-vfpm-58rq-9qcg).

Angular's dev server loads Vite through `@angular/build`; a patched root Vite
alone did not repair that nested copy. TechRadar's development command exposes
Vite with `--host 0.0.0.0`. These advisories concern development tooling;
installation does not by itself prove every attack prerequisite or an affected
production runtime.

Remove the scoped override after verifying compatibility with Angular build's
own patched Vite dependency. Check a fresh
resolution and every nested copy, both npm audits, harmless advisory probes,
Angular development serving and tests, client/admin and Storybook builds, and
the TechRadar build. Keep the web workspace's direct safe Vite minimum while
other direct Vite consumers still require it.

## Removed web and mobile npm overrides

Reviewed and removed on 2026-12-27. The current parents cover the earlier
security fixes without these overrides.

| Workspace | Removed override | Resolution without the override |
| --- | --- | --- |
| Web | [`uuid ^11.1.1`](https://github.com/alexindima/food-diary/commit/801b9ceb41) | No installed consumer requests `uuid`, including in a fresh resolution. |
| Web | [`handlebars 4.7.10`](https://github.com/alexindima/food-diary/commit/11128896f1) | `@boundaries/elements 3.3.4` and `@boundaries/policies 1.1.0` both require exactly `4.7.10`. |
| Web | [`concurrently > shell-quote 1.11.0`](https://github.com/alexindima/food-diary/commit/106e810e70) | `concurrently 10.1.0` requires exactly `1.12.0`. The old override forced a downgrade. |
| Mobile | [`brace-expansion 5.0.12`](https://github.com/alexindima/food-diary/commit/0b772788a2) | `minimatch 11.0.10` requires `^5.0.12`. The existing lockfile still resolves `5.0.12`. |

## Removed qs override

Removed on 2026-10-25. The web workspace's global `qs 6.16.0` override
originated in dependency-security commit `b122206c83`. It is now unnecessary:
the only consumers are `express 5.3.0`, which requires `^6.16.0`, and
`body-parser 2.4.0`, which requires `^6.16.1`. Keeping the old override would
force the latter below its declared minimum.

The body-parser update fixes
[GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828).
A fresh isolated resolution of both exact parent versions without an override
selects a single `qs 6.16.1`; the retained application lockfile uses that same
version. Verify all copies, npm audit, nested-query/array-limit/prototype controls,
and compressed JSON parsing when updating these parents. Keep the override
removed while every consumer's declared range resolves a safe version.

## Removed npm braces mitigation

Removed on 2026-11-16. Stylelint 18 and `eslint-plugin-boundaries` 7.4.3
leave the web workspace with no `braces` installations in the lockfile.
The local patch for [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)
and its npm, CI and Docker installation steps were retired with that graph change.

## Removed NuGet cryptography pins

The update to ASP.NET Core DataProtection `11.0.0` removed the
`System.Security.Cryptography.Xml` `10.0.13` pin from full persistence
composition, Identity infrastructure, and Wearables infrastructure. DataProtection
requires XML `11.0.0` or later when resolved as a NuGet package. The ASP.NET Core
11 shared framework also supplies the XML and Pkcs assemblies.
The former XML pin addressed
[GHSA-7hqp-7c5m-4vq6](https://github.com/advisories/GHSA-7hqp-7c5m-4vq6),
[GHSA-c399-9853-6jmj](https://github.com/advisories/GHSA-c399-9853-6jmj), and
[GHSA-r955-8q5j-3h83](https://github.com/advisories/GHSA-r955-8q5j-3h83).

The earlier MailKit `4.18.2` update removed the Pkcs pin by bringing in
MimeKit `4.18.2`, which required Pkcs `10.0.13` or later. That constraint addressed
[GHSA-2fmv-rv2c-59x7](https://github.com/advisories/GHSA-2fmv-rv2c-59x7) and
[GHSA-846f-f764-76mx](https://github.com/advisories/GHSA-846f-f764-76mx).
MailKit `5.0.0` depends on `MimeKit.Core` for MIME handling. XML `11.0.0`
requires Pkcs `11.0.0` or later when it is resolved as a NuGet package.
