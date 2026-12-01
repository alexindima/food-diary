[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$plan = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') `
    -ProposedPath 'Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/UserAdministrationMutationServiceTests.cs' `
    -Query 'cover the currently uncovered branches' `
    -Format Json | ConvertFrom-Json

if ($plan.scope.testProject -ne 'Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/FoodDiary.Modules.Admin.Application.Tests.csproj') { throw 'Coverage plan inferred the wrong test project.' }
if ($plan.commands.dotCover -notmatch 'target-working-directory' -or $plan.commands.dotCover -notmatch 'FullyQualifiedName~') { throw 'dotCover plan is missing its reproducible working directory or focused test filter.' }
if ($plan.commands.xplatCoverage -notmatch 'coverage\.runsettings') { throw 'XPlat coverage fallback is missing repository settings.' }
if ($plan.scope.integration) { throw 'Unit-test coverage plan was incorrectly classified as integration coverage.' }

$partialTest = 'Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.CancellationTests.cs'
$partialPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') `
    -ProposedPath @($partialTest, 'FoodDiary.slnx') -Format Json | ConvertFrom-Json
if ($partialPlan.scope.granularity -ne 'test-type' -or $partialPlan.scope.testFilter -notmatch '\.BillingFeatureTests$' -or
    ($partialPlan.unmappedPaths -join ',') -ne 'FoodDiary.slnx' -or ($partialPlan.notes -join ' ') -notmatch 'partial test type') {
    throw 'Coverage planning hid an unresolved scope or overstated precision for a partial test class.'
}

$multiProject = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') -ProposedPath @(
    'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/ActiveSessionManagementTests.cs'
    'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/IdentifierCopyContractTests.cs'
    'Tooling/tests/FoodDiary.Development.Mcp.Tests/WikiQueryServiceTests.FlowScope.cs'
) -Format Json | ConvertFrom-Json
if (@($multiProject.plans).Count -ne 2 -or $null -ne $multiProject.commands) { throw 'Multiple .NET test projects must produce independent coverage plans.' }
$identityPlan = @($multiProject.plans | Where-Object { $_.scope.testProject -match 'FoodDiary.Modules.Identity.Application.Tests\.csproj$' })
$mcpPlan = @($multiProject.plans | Where-Object { $_.scope.testProject -match 'FoodDiary.Development.Mcp.Tests\.csproj$' })
if ($identityPlan.Count -ne 1 -or $mcpPlan.Count -ne 1 -or
    $identityPlan[0].commands.focusedTest -notmatch 'ActiveSessionManagementTests' -or
    $identityPlan[0].commands.focusedTest -notmatch '\|FullyQualifiedName~FoodDiary.Modules.Identity.Application.Tests.IdentifierCopyContractTests' -or
    $identityPlan[0].commands.focusedTest -match 'WikiQueryServiceTests' -or
    $mcpPlan[0].commands.focusedTest -notmatch 'FullyQualifiedName~FoodDiary.Development.Mcp.Tests.WikiQueryServiceTests' -or
    $mcpPlan[0].commands.focusedTest -match 'ActiveSessionManagementTests') { throw 'Coverage commands did not preserve project-specific test types.' }
if ($identityPlan[0].commands.xplatCoverage -notmatch 'coverage\.runsettings' -or $mcpPlan[0].commands.xplatCoverage -notmatch 'coverage\.runsettings' -or
    $identityPlan[0].commands.dotCover -eq $mcpPlan[0].commands.dotCover) { throw 'Each .NET project requires its own coverage commands.' }

$toolTests = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') -ProposedPath @(
    '.llm-wiki/tools/Test-LlmWikiTraceOutput.ps1'
    'scripts/ai/task-runtime.test.mjs'
) -Format Json | ConvertFrom-Json
$powershellPlan = @($toolTests.plans | Where-Object { $_.scope.framework -eq 'powershell' })
$nodePlan = @($toolTests.plans | Where-Object { $_.scope.framework -eq 'node' })
if ($powershellPlan.Count -ne 1 -or $nodePlan.Count -ne 1 -or
    $powershellPlan[0].commands.focusedTest -ne 'pwsh -NoProfile -File .llm-wiki/tools/Test-LlmWikiTraceOutput.ps1' -or
    $nodePlan[0].commands.focusedTest -ne 'node --test scripts/ai/task-runtime.test.mjs' -or
    $null -ne $powershellPlan[0].commands.coverage -or $null -ne $nodePlan[0].commands.coverage) {
    throw 'PowerShell and Node test files require focused native commands without invented coverage.'
}

$browserPlan = $null
try { $browserPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') -ProposedPath 'FoodDiary.Web.Client/e2e/client-smoke/auth-recovery.spec.ts' -Format Json | ConvertFrom-Json } catch { Write-Host "Browser coverage diagnosis: $($_.Exception.Message)" }
if ($null -eq $browserPlan -or $browserPlan.scope.framework -ne 'playwright' -or $null -ne $browserPlan.commands.coverage -or $browserPlan.commands.focusedTest -notmatch 'test:e2e:client:smoke') { throw 'Playwright scenarios were sent to the Angular coverage planner.' }
$loadingSpec = 'FoodDiary.Web.Client/e2e/web-guidance/loading.spec.ts'
$networkSpec = 'FoodDiary.Web.Client/e2e/client-smoke/client-smoke.spec.ts'
$browserSplit = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') -ProposedPath @($loadingSpec, $networkSpec) -Format Json | ConvertFrom-Json
if (@($browserSplit.plans | Where-Object {
        $_.scope.granularity -eq 'spec' -and $_.commands.focusedTest -match 'test:guidance:platform -- e2e/web-guidance/loading\.spec\.ts'
    }).Count -ne 1 -or
    @($browserSplit.plans | Where-Object {
        $_.scope.granularity -eq 'spec-subset' -and $_.commands.focusedTest -match 'test:e2e:client:(smoke|network-audit) -- e2e/client-smoke/client-smoke\.spec\.ts'
    }).Count -ne 2 -or @($browserSplit.plans | Where-Object { $null -ne $_.commands.coverage }).Count -gt 0) {
    throw 'Playwright coverage planning misrepresented the unfiltered and complementary subset runners.'
}
$liveBrowser = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') -ProposedPath 'FoodDiary.Web.Client/e2e/client-live/persistence.spec.ts' -Format Json | ConvertFrom-Json
if ($liveBrowser.scope.framework -ne 'playwright' -or $liveBrowser.plans[0].scope.granularity -ne 'suite' -or
    -not $liveBrowser.plans[0].scope.optIn -or $null -ne $liveBrowser.commands.focusedTest -or $null -ne $liveBrowser.commands.coverage -or
    $liveBrowser.commands.suiteTest -ne 'cd FoodDiary.Web.Client && npm run test:e2e:client:live') {
    throw 'Owned client-live coverage guidance must present the opt-in suite without a spec argument or coverage claim.'
}

$clientRoot = (Resolve-Path (Join-Path $PSScriptRoot '../../FoodDiary.Web.Client')).Path
foreach ($entry in @(@('src/app', 'app'), @('projects/fooddiary-admin', 'admin'), @('projects/fd-ui-kit', 'ui-kit'), @('projects/fd-tour', 'tour'))) {
    $file = @(Get-ChildItem -LiteralPath (Join-Path $clientRoot $entry[0]) -Recurse -File -Filter '*.spec.ts' | Select-Object -First 1)[0]
    $relative = 'FoodDiary.Web.Client/' + $file.FullName.Substring($clientRoot.Length + 1).Replace('\', '/')
    $frontend = & (Join-Path $PSScriptRoot 'Get-LlmWikiCoveragePlan.ps1') -ProposedPath $relative -Format Json | ConvertFrom-Json
    if ($frontend.commands.coverage -notmatch ('npm run test:coverage:' + [regex]::Escape($entry[1]) + ' -- --include=')) { throw "Frontend coverage selected the wrong script for '$relative'." }
    if ($frontend.commands.focusedTest -notmatch ('npm run test:ci:' + [regex]::Escape($entry[1]) + ' -- --include=')) { throw 'Frontend coverage invented a focused script.' }
    if ($frontend.commands.PSObject.Properties['dotCover']) { throw 'Frontend coverage incorrectly requested a .NET coverage runner.' }
}
Write-Host 'Frontend coverage plans passed for all four Angular projects.'
Write-Host 'LLM Wiki coverage plan regression passed.'
