[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'Test-LlmWikiModuleTestRoots.ps1')
& (Join-Path $PSScriptRoot 'Test-LlmWikiProjectLookup.ps1')
& (Join-Path $PSScriptRoot 'Test-LlmWikiNativeTestDiscovery.ps1')
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$tool = Join-Path $PSScriptRoot 'Get-LlmWikiTestPlan.ps1'
# A command handler can be covered through its request instead of its class.
# Keep one compact mixed plan here so alphabetical fan-out is observable.
$mixedSources = @(
    'Modules/Billing/Application/Commands/RenewDueSubscriptions/RenewDueSubscriptionsCommandHandler.cs'
    'Modules/Dietologist/Application/Commands/SendClientTaskReminders/SendClientTaskRemindersCommandHandler.cs'
    'Modules/Fasting/Presentation/Controllers/FastingController.cs'
    'Modules/Identity/Application/Authentication/Commands/RestoreAccount/RestoreAccountCommandHandler.cs'
    'Modules/Products/FoodQuality/ValueObjects/FoodQualityScore.cs'
    'Modules/Users/Application/Commands/UpdateUser/UpdateUserCommandHandler.cs'
)
$mixedDiff = [pscustomobject]@{ scopes = @('Backend'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = $mixedSources }
$mixedPolicy = [pscustomobject]@{ matchedRules = @(); requiredChecks = @(); reviewObligations = @() }
$mixed = & $tool -DiffInput $mixedDiff -PolicyInput $mixedPolicy -ChangedPath $mixedSources -Limit 8 -NoBaseline -Format Json | ConvertFrom-Json
foreach ($name in @('ClientTaskReminderConcurrencyTests', 'StarsAccountActivationApiTests', 'FastingApiIntegrationTests',
    'AdditionalFeatureControllerTests', 'FoodQualityScoreTests', 'UpdateUserCommandHandlerTests')) {
    if (-not ($mixed.focusedTestFiles -like "*/$name.cs")) {
        throw "Compact mixed plan missed $name. Got $($mixed.focusedTestFiles -join ', ')"
    }
}
if ($mixed.focusedTestFiles.Count -gt 8 -or -not ($mixed.focusedTestFiles -like 'Modules/Billing/tests/*') -or
    -not ($mixed.commands.command -like 'dotnet test Hosts/tests/FoodDiary.Web.Api.IntegrationTests/*')) {
    throw 'Mixed plan lost the owning module, executable integration project or result bound.'
}
$featureSources = @(
    'Modules/MealPlanning/Presentation/ShoppingLists/Controllers/ShoppingListsController.cs'
    'Modules/Products/Application/Commands/UpdateProduct/UpdateProductCommandHandler.cs'
    'Modules/Meals/Application/Commands/UpdateMeal/UpdateMealCommandHandler.cs'
    'Modules/Recipes/Presentation/Mappings/RecipeHttpMappings.cs'
    'Modules/Recipes/Contracts/Moderation/IRecipeModerationAdministration.cs'
    'Modules/Notifications/Application/Commands/CleanupExpiredNotifications/CleanupExpiredNotificationsCommandHandler.cs'
)
$featureDiff = [pscustomobject]@{ scopes = @('Backend'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = $featureSources }
$featurePlan = & $tool -DiffInput $featureDiff -PolicyInput $mixedPolicy -ChangedPath $featureSources -Limit 8 -NoBaseline -Format Json | ConvertFrom-Json
foreach ($test in @('ShoppingListRevisionApiTests', 'ProductsFeatureTests.MeasurementUpdateTests',
        'MealsFeatureTests.UpdateCommandTests', 'RecipeHttpMappingsTests', 'RecipeModerationIntegrationTests',
        'NotificationsFeatureTests.MappingAndCleanup')) {
    if (-not ($featurePlan.focusedTestFiles -like "*/$test.cs")) {
        throw "Feature plan omitted $test in the first eight. Got $($featurePlan.focusedTestFiles -join ', ')"
    }
}
$mealPlan = & $tool -ChangedPath 'Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs' -NoBaseline -Format Json | ConvertFrom-Json
$requiredMealTests = @($mealPlan.focusedTestDetails | Where-Object priority -eq 'required' | ForEach-Object path)
if (-not ($requiredMealTests -match '/MealsFeatureTests\.CreateCommandTests\.cs$') -or
    ($requiredMealTests -match '/(WikiQueryServiceTests|SqliteModuleContractReaderTests|CollaborationAuditInterceptorTests)\.cs$')) {
    throw "CreateMeal must select behavior tests without a fixture string or a private method name from elsewhere. Got $($requiredMealTests -join ', ')"
}
$nodeSource = 'scripts/ai/task-frontend-workspace.mjs'
$nodeTest = 'scripts/ai/task-runtime.test.mjs'
$nodeCommand = "node --test $nodeTest"
$toolingDiff = [pscustomobject]@{ scopes = @('Tooling', 'Tests'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = @($nodeSource, $nodeTest) }
$toolingArguments = @{
    DiffInput = $toolingDiff
    PolicyInput = [pscustomobject]@{ matchedRules = @(); requiredChecks = @(); reviewObligations = @() }
    FrontendContractsInput = [pscustomobject]@{ components = @(); consumerEdges = @() }
    NoBaseline = $true
}
$nodePlans = @(
    (& $tool @toolingArguments -ProposedPath @($nodeSource, $nodeTest) -Format Json | ConvertFrom-Json)
    (& $tool @toolingArguments -ChangedPath $nodeSource -Format Json | ConvertFrom-Json)
    (& $tool @toolingArguments -Format Json | ConvertFrom-Json)
)
$handlerPath = 'Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs'
$handlerPlan = & $tool @toolingArguments -ChangedPath $handlerPath -Format Json | ConvertFrom-Json
if (-not @($handlerPlan.focusedTestDetails | Where-Object { $_.path -like '*/MealsFeatureTests.CreateCommandTests.cs' })) {
    throw 'A direct CreateMealCommandHandler test was not selected.'
}
if (@($handlerPlan.focusedTestDetails | Where-Object { $_.priority -eq 'required' -and $_.path -match '(barcode-scanner|image-upload-field|ai-input-bar)\.spec\.ts$' }).Count) {
    throw 'A C# Handle method matched an unrelated TypeScript comment or local variable.'
}
$expectedReasons = @('changed-test', 'direct-node-test-owner', 'changed-test')
for ($index = 0; $index -lt $nodePlans.Count; $index++) {
    $nodePlan = $nodePlans[$index]
    if (@($nodePlan.focusedTestDetails | Where-Object { $_.path -eq $nodeTest -and $_.reason -eq $expectedReasons[$index] }).Count -ne 1 -or
        @($nodePlan.commands | Where-Object { $_.id -eq 'focused-node' -and $_.command -eq $nodeCommand -and $_.priority -eq 'required' }).Count -ne 1 -or
        @($nodePlan.commands).Count -ne 1) { throw "Node tooling plan $index did not select the applicable native test and runnable command." }
    if ($nodePlan.prerequisites.dotnetSdk.required -or -not $nodePlan.prerequisites.nodeRuntime.required) {
        throw 'A Node-only test plan advertised incorrect runtime prerequisites.'
    }
}
$nodeDirectoryPlan = & $tool @toolingArguments -ProposedPath @('scripts/ai', $nodeSource) `
    -Intent 'Find native Node tests for the task workspace tooling' -Limit 12 -Format Json | ConvertFrom-Json
if (@($nodeDirectoryPlan.focusedTestDetails | Where-Object {
        $_.path -eq $nodeTest -and $_.reason -eq 'direct-node-test-owner'
    }).Count -ne 1 -or
    @($nodeDirectoryPlan.commands | Where-Object {
        $_.id -eq 'focused-node' -and $_.command -match "(?:^| )$([regex]::Escape($nodeTest))(?: |$)"
    }).Count -ne 1) {
    throw 'The planned Node directory displaced the owning test for the exact source file.'
}
$fixtureSource = 'FoodDiary.Web.Client/e2e/support/openapi-fixtures.mjs'
$fixtureTests = @('FoodDiary.Web.Client/scripts/openapi-fixtures.test.mjs', 'FoodDiary.Web.Client/scripts/smoke-fixture-contract.test.mjs')
$crossDirectoryNodePlan = & $tool @toolingArguments -ProposedPath $fixtureSource -Format Json | ConvertFrom-Json
foreach ($fixtureTest in $fixtureTests) {
    if (@($crossDirectoryNodePlan.focusedTestDetails | Where-Object { $_.path -eq $fixtureTest -and $_.reason -eq 'direct-node-test-owner' }).Count -ne 1 -or
        @($crossDirectoryNodePlan.commands | Where-Object { $_.id -eq 'focused-node' -and $_.command.Contains($fixtureTest) }).Count -ne 1) {
        throw "The cross-directory Node import did not select $fixtureTest."
    }
}
$fixtureReceiptPlan = & $tool @toolingArguments -ProposedPath $fixtureSource `
    -ExecutedCheck 'cd FoodDiary.Web.Client && npm run test:fixtures' -Format Json | ConvertFrom-Json
$filteredFixturePlan = & $tool @toolingArguments -ProposedPath $fixtureSource `
    -ExecutedCheck 'cd FoodDiary.Web.Client && npm run test:fixtures -- --test-name-pattern=skips-others' -Format Json | ConvertFrom-Json
$receiptCheck = $fixtureReceiptPlan.commands | Where-Object id -eq 'focused-node'
$filteredCheck = $filteredFixturePlan.commands | Where-Object id -eq 'focused-node'
if ($receiptCheck.status -ne 'satisfied' -or $receiptCheck.receipt.source -ne 'executedChecksCoverage' -or $filteredCheck.status -ne 'pending') {
    throw 'The exact equivalent Node suite evidence was lost, or execution with extra npm arguments covered unrelated tests.'
}

$changedFlowTest = 'Tooling/tests/FoodDiary.Development.Mcp.Tests/WikiQueryServiceTests.FlowScope.cs'
$flowArguments = @{} + $toolingArguments
$flowArguments.Remove('NoBaseline')
$flowArguments.DiffInput = [pscustomobject]@{ scopes = @('Tests'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = @($changedFlowTest) }
foreach ($flowIntent in @('', 'Fix active sessions')) {
    $rangePlan = & $tool @flowArguments -BaseRef HEAD^ -Intent $flowIntent -Format Json | ConvertFrom-Json
    if (@($rangePlan.focusedTestDetails | Where-Object { $_.path -eq $changedFlowTest -and $_.reason -eq 'changed-test' -and $_.priority -eq 'required' }).Count -ne 1) {
        throw "Explicit working-tree base lost the exact changed file with intent '$flowIntent'."
    }
}
$explicitFlowPlan = & $tool @flowArguments -ChangedPath $nodeSource -Intent 'Fix active sessions' -Format Json | ConvertFrom-Json
if ($changedFlowTest -in $explicitFlowPlan.focusedTestFiles -or $nodeTest -notin $explicitFlowPlan.focusedTestFiles) {
    throw 'An explicit path lost precedence to injected diff paths or live intent grounding.'
}

$emptyPlanText = & $tool @toolingArguments -ChangedPath 'README.md' -Format Text 6>&1 | Out-String
if ($emptyPlanText -notmatch 'No focused verification was discovered' -or $emptyPlanText -notmatch 'API compatibility baseline unavailable') {
    throw 'Text test-plan hid actionable warnings from the JSON result.'
}

$webmcpSpecs = @(Get-ChildItem -LiteralPath (Join-Path $repositoryRoot 'FoodDiary.Web.Client/projects/fd-webmcp/src/lib') -File -Filter '*.spec.ts' |
    Sort-Object Name | Select-Object -First 5 |
    ForEach-Object { $_.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/') })
if ($webmcpSpecs.Count -ne 5) { throw 'The mixed Angular fixture requires five tracked WebMCP specs.' }
$clientSpec = 'FoodDiary.Web.Client/src/app/interceptor/auth.interceptor.spec.ts'
$mixedAngularSpecs = $webmcpSpecs + $clientSpec
$mixedAngularArguments = @{} + $toolingArguments
$mixedAngularArguments.DiffInput = [pscustomobject]@{
    scopes = @('Frontend', 'Tests'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = $mixedAngularSpecs
}
$mixedAngular = & $tool @mixedAngularArguments -ChangedPath $mixedAngularSpecs -Format Json | ConvertFrom-Json
foreach ($spec in $mixedAngularSpecs) {
    $include = '--include=' + $spec.Substring('FoodDiary.Web.Client/'.Length)
    $script = if ($spec -eq $clientSpec) { 'test:ci:app' } else { 'test:ci:webmcp' }
    if (@($mixedAngular.commands | Where-Object {
        $_.source -eq 'focused-test' -and $_.command.Contains("npm run $script -- ") -and $_.command.Contains($include)
    }).Count -ne 1) {
        throw "A selected Angular spec has no focused command: $spec"
    }
}
if (@($mixedAngular.commands | Where-Object source -eq 'consumer-graph').Count -gt 0) {
    throw 'Angular test-only declarations were inferred as C# consumers.'
}
$webmcpSatisfied = & $tool @mixedAngularArguments -ChangedPath $webmcpSpecs[0] -ExecutedCheck 'cd FoodDiary.Web.Client && npm run verify' -Format Json | ConvertFrom-Json
$webmcpCheck = @($webmcpSatisfied.commands | Where-Object { $_.command -match 'npm run test:ci:webmcp\b' })
if ($webmcpCheck.Count -ne 1 -or $webmcpCheck[0].status -ne 'satisfied' -or $webmcpCheck[0].receipt.source -ne 'executedChecksCoverage') {
    throw 'The verified frontend aggregate did not satisfy the focused WebMCP runner.'
}

$testProject = 'Tooling/tests/FoodDiary.Development.Mcp.Tests/FoodDiary.Development.Mcp.Tests.csproj'
$changedProjectPlan = & $tool @toolingArguments -ChangedPath $testProject -Format Json | ConvertFrom-Json
$plannedProjectPlan = & $tool @toolingArguments -ProposedPath $testProject -Format Json | ConvertFrom-Json
$projectDiffArguments = @{} + $toolingArguments
$projectDiffArguments.DiffInput = [pscustomobject]@{ scopes = @('Tests'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = @($testProject) }
$inferredProjectPlan = & $tool @projectDiffArguments -Format Json | ConvertFrom-Json
foreach ($projectPlan in @($changedProjectPlan, $plannedProjectPlan, $inferredProjectPlan)) {
    if (@($projectPlan.commands | Where-Object { $_.command -eq "dotnet test $testProject --no-restore" -and $_.priority -eq 'required' }).Count -ne 1) {
        throw 'A changed or planned test project lacks its required owning command.'
    }
}
$solutionPlan = & $tool @toolingArguments -ProposedPath 'FoodDiary.slnx' -Format Json | ConvertFrom-Json
$architectureProject = 'Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj'
$coveredSolution = & $tool @toolingArguments -ProposedPath 'FoodDiary.slnx' -ExecutedCheck "dotnet test $architectureProject --no-restore" -Format Json | ConvertFrom-Json
$narrowSolution = & $tool @toolingArguments -ProposedPath 'FoodDiary.slnx' -ExecutedCheck "dotnet test $architectureProject --filter FullyQualifiedName~UnrelatedTests" -Format Json | ConvertFrom-Json
$narrowAssembly = & $tool @toolingArguments -ProposedPath 'FoodDiary.slnx' -ExecutedCheck "dotnet test $testProject --no-restore" -Format Json | ConvertFrom-Json
if (@($coveredSolution.commands | Where-Object {
        $_.reason -eq 'solution-architecture-guardrail' -and $_.status -eq 'satisfied' -and $_.receipt.source -eq 'executedChecksCoverage'
    }).Count -ne 2 -or
    @(@($narrowSolution.commands) + @($narrowAssembly.commands) | Where-Object {
        $_.reason -eq 'solution-architecture-guardrail' -and $_.status -ne 'pending'
    }).Count -gt 0) {
    throw 'The planner must reuse only unfiltered checks from the same owning .NET project.'
}
foreach ($testClass in @('ProjectDependencyMatrixTests', 'SolutionModuleFolderTests')) {
    if ("Tooling/tests/FoodDiary.ArchitectureTests/$testClass.cs" -notin $solutionPlan.focusedTestFiles -or
        @($solutionPlan.commands | Where-Object {
            $_.priority -eq 'required' -and $_.command -eq "dotnet test $architectureProject --filter FullyQualifiedName~$testClass --no-restore"
        }).Count -ne 1) {
        throw "The solution scope did not select its focused $testClass check."
    }
}
$powerShellSpec = '.llm-wiki/tools/Test-LlmWikiAdaptiveWorkflow.ps1'
$powerShellPlan = & $tool @toolingArguments -ChangedPath $powerShellSpec -Format Json | ConvertFrom-Json
if ($powerShellSpec -notin @($powerShellPlan.focusedTestFiles) -or
    @($powerShellPlan.commands | Where-Object { $_.command -eq "pwsh -NoProfile -File $powerShellSpec" -and $_.priority -eq 'required' }).Count -ne 1) {
    throw 'The exact PowerShell test did not get a focused command.'
}
$powerShellOwner = '.llm-wiki/tools/Get-LlmWikiAdaptiveWorkflow.ps1'
$companionPlan = & $tool @toolingArguments -ChangedPath $powerShellOwner -Format Json | ConvertFrom-Json
if (@($companionPlan.focusedTestDetails | Where-Object { $_.path -eq $powerShellSpec -and $_.reason -eq 'direct-powershell-test-owner' }).Count -ne 1 -or
    @($companionPlan.commands | Where-Object { $_.command -eq "pwsh -NoProfile -File $powerShellSpec" -and $_.priority -eq 'required' }).Count -ne 1) {
    throw 'The existing PowerShell companion did not get a focused command.'
}
$liveBrowserSpec = 'FoodDiary.Web.Client/e2e/client-live/persistence.spec.ts'
$liveBrowserPlan = & $tool @toolingArguments -ChangedPath $liveBrowserSpec -Format Json | ConvertFrom-Json
$liveBrowserChecks = @($liveBrowserPlan.commands | Where-Object source -eq 'browser-suite')
if ($liveBrowserChecks.Count -ne 1 -or
    $liveBrowserChecks[0].command -ne 'cd FoodDiary.Web.Client && npm run test:e2e:client:live' -or
    $liveBrowserChecks[0].browserGranularity -ne 'suite' -or $liveBrowserChecks[0].priority -ne 'contextual' -or
    ($liveBrowserPlan.warnings -join ' ') -notmatch 'runner accepts no spec argument') {
    throw 'The explicit live browser path did not produce a clearly scoped, opt-in browser suite.'
}
$loadingSpec = 'FoodDiary.Web.Client/e2e/web-guidance/loading.spec.ts'
$networkSpec = 'FoodDiary.Web.Client/e2e/client-smoke/client-smoke.spec.ts'
$browserScopePlan = & $tool @toolingArguments -ChangedPath @($loadingSpec, $networkSpec) -Format Json | ConvertFrom-Json
$browserChecks = @($browserScopePlan.commands | Where-Object source -eq 'focused-browser-test')
if ($browserChecks.Count -ne 3 -or
    @($browserChecks | Where-Object { $_.command -match 'test:guidance:platform -- e2e/web-guidance/loading\.spec\.ts' -and $_.browserGranularity -eq 'spec' }).Count -ne 1 -or
    @($browserChecks | Where-Object { $_.command -match 'test:e2e:client:(smoke|network-audit) -- e2e/client-smoke/client-smoke\.spec\.ts' -and $_.browserGranularity -eq 'spec-subset' }).Count -ne 2) {
    throw 'Test planning lost the full loading spec or one of the two complementary client Playwright configurations.'
}

$recipeMutationConfig = 'Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/stryker-config.json'
$mutationPlan = & $tool @toolingArguments -ProposedPath $recipeMutationConfig `
    -Intent 'Change which recipe mutations are covered by Stryker' -Format Json | ConvertFrom-Json
if (@($mutationPlan.commands | Where-Object { $_.command -eq 'node scripts/ai/verify-nutrition-mutation.mjs' -and $_.priority -eq 'required' }).Count -ne 1 -or
    -not $mutationPlan.prerequisites.dotnetSdk.required -or -not $mutationPlan.prerequisites.nodeRuntime.required) {
    throw 'The selected recipe Stryker configuration lacks its focused mutation verification.'
}

$historyFixtureBase = [IO.Path]::GetTempPath()
$historyFixture = [IO.Path]::GetFullPath((Join-Path $historyFixtureBase ("llm-wiki-node-history-" + [guid]::NewGuid().ToString('N'))))
if ((Split-Path -Parent $historyFixture) -ne $historyFixtureBase.TrimEnd('\', '/')) { throw 'Unexpected Node history fixture path.' }
try {
    $historyTools = Join-Path $historyFixture '.llm-wiki/tools'
    $null = New-Item -ItemType Directory -Path @($historyTools, (Join-Path $historyFixture 'scripts/ai'), (Join-Path $historyFixture 'FoodDiary.Web.Client'))
    foreach ($helper in @(
        'Invoke-LlmWikiMcpCommand', 'Get-LlmWikiTestPlan', 'LlmWikiQueryCache', 'LlmWikiVerificationReceipts', 'LlmWikiModuleTestRoots',
        'LlmWikiProjectLookup', 'LlmWikiSourceInventory', 'LlmWikiNativeTestDiscovery', 'LlmWikiFrontendTestRunner',
        'LlmWikiGitPaths', 'LlmWikiChangeSetSnapshot', 'LlmWikiNativeCompilation', 'LlmWikiJson'
    )) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot "$helper.ps1") -Destination $historyTools
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LlmWikiTestSourceScanner.cs') -Destination $historyTools
    [IO.File]::WriteAllText((Join-Path $historyFixture 'FoodDiary.Web.Client/package.json'), '{}')
    [IO.File]::WriteAllText((Join-Path $historyFixture 'FoodDiary.Web.Client/angular.json'), '{}')
    $oldSource = 'scripts/ai/generator.mjs'
    $oldTest = 'scripts/ai/workspace.test.mjs'
    $newTest = 'scripts/ai/generator.test.mjs'
    $testHeader = "import test from 'node:test';"
    $ownerImport = "import './generator.mjs';"
    [IO.File]::WriteAllText((Join-Path $historyFixture $oldSource), 'export const version = 1;')
    [IO.File]::WriteAllLines((Join-Path $historyFixture $oldTest), [string[]]@($testHeader, $ownerImport))
    $crossSource = 'scripts/ai/cross-target.mjs'
    $crossTest = 'checks/cross-owner.test.mjs'
    $null = [IO.Directory]::CreateDirectory((Join-Path $historyFixture 'checks'))
    [IO.File]::WriteAllText((Join-Path $historyFixture $crossSource), 'export const version = 1;')
    [IO.File]::WriteAllLines((Join-Path $historyFixture $crossTest), [string[]]@($testHeader, "import '../scripts/ai/cross-target.mjs';"))
    $oldAngularTest = 'FoodDiary.Web.Client/src/app/history.spec.ts'
    $newAngularTest = 'FoodDiary.Web.Client/src/app/current-only.spec.ts'
    $oldBrowserTest = 'FoodDiary.Web.Client/e2e/client-smoke/history.spec.ts'
    $unsupportedAngularTest = 'FoodDiary.Web.Client/projects/fd-webmcp/src/lib/unsupported.spec.ts'
    $oldBackendTest = 'Tooling/tests/History.Tests/Nested/HistoryTests.cs'
    $oldBackendProject = 'Tooling/tests/History.Tests/History.Tests.csproj'
    $newBackendProject = 'Tooling/tests/History.Tests/Replacement.Tests.csproj'
    $oldFrontendPackage = '{"scripts":{"test:ci":"ng test --watch=false","test:e2e:client:smoke":"playwright test -c playwright.client.smoke.config.ts"}}'
    $oldFrontendWorkspace = '{"projects":{"food-diary-web-client":{"architect":{"test":{"builder":"@angular/build:unit-test"}}}}}'
    $frontendPackagePath = 'FoodDiary.Web.Client/package.json'
    $frontendWorkspacePath = 'FoodDiary.Web.Client/angular.json'
    [IO.File]::WriteAllText((Join-Path $historyFixture $frontendPackagePath), $oldFrontendPackage)
    [IO.File]::WriteAllText((Join-Path $historyFixture $frontendWorkspacePath), $oldFrontendWorkspace)
    $historicalTests = @($oldAngularTest, $oldBrowserTest, $unsupportedAngularTest, $oldBackendTest, $oldBackendProject)
    foreach ($testPath in $historicalTests) {
        $absolute = Join-Path $historyFixture $testPath
        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($absolute))
        [IO.File]::WriteAllText($absolute, '')
    }
    # Keep the inputs fixed while exercising the real planner, Git and receipts.
    [IO.File]::WriteAllText((Join-Path $historyTools 'Get-LlmWikiDiffContext.ps1'),
        "@{ scopes=@('Tooling'); modules=@(); focusedTests=@(); recommendedChecks=@(); changedPaths=@('$oldSource') } | ConvertTo-Json")
    [IO.File]::WriteAllText((Join-Path $historyTools 'Test-LlmWikiChangePolicy.ps1'),
        '@{ matchedRules=@(); requiredChecks=@(); reviewObligations=@() } | ConvertTo-Json')
    [IO.File]::WriteAllLines((Join-Path $historyFixture '.gitignore'), [string[]]@('.artifacts/', 'node_modules/'))
    git -C $historyFixture init --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the Node history fixture.' }
    git -C $historyFixture -c core.autocrlf=false add -- .gitignore .llm-wiki/tools $oldSource $oldTest $crossSource $crossTest $frontendPackagePath $frontendWorkspacePath @historicalTests
    if ($LASTEXITCODE -ne 0) { throw 'Could not stage the Node history fixture.' }
    git -C $historyFixture -c user.name='LLM Wiki' -c user.email='llm-wiki@example.invalid' -c commit.gpgsign=false commit --quiet -m baseline
    if ($LASTEXITCODE -ne 0) { throw 'Could not record the Node history fixture baseline.' }
    $historyHead = (git -C $historyFixture rev-parse HEAD | Select-Object -First 1).Trim()
    if ($LASTEXITCODE -ne 0 -or $historyHead -notmatch '^[a-f0-9]{40}$') { throw 'Could not resolve the Node history fixture baseline.' }
    $graph = Join-Path $historyFixture '.artifacts/llm-wiki/code-graph'
    $null = [IO.Directory]::CreateDirectory($graph)
    $marker = Join-Path $graph 'code-graph.fingerprint'
    $planRequest = Join-Path $historyFixture '.git/request.json'
    function Get-FixturePlan([bool]$ExpectHit, [hashtable]$Overrides = @{}) {
        $requestArguments = @{ ChangedPath = @($oldSource); NoBaseline = $true; Format = 'Json' }
        foreach ($key in $Overrides.Keys) { $requestArguments[$key] = $Overrides[$key] }
        [IO.File]::WriteAllText($planRequest, (@{ schemaVersion = 1; arguments = $requestArguments } | ConvertTo-Json -Depth 5))
        $output = & (Join-Path $historyTools 'Invoke-LlmWikiMcpCommand.ps1') -Command test-plan -RequestFile $planRequest -WikiPath $historyTool -Verbose 4>&1
        $timings = @($output | Where-Object { $_ -is [System.Management.Automation.VerboseRecord] })
        if ([bool]($timings -match 'phase=response-cache-hit') -ne $ExpectHit -or
            [bool]($timings -match 'phase=rank-checks-and-serialize') -eq $ExpectHit) {
            throw "Unexpected plan reuse (expected hit=$ExpectHit): $timings"
        }
        $output | Where-Object { $_ -is [string] } | ConvertFrom-Json
    }
    $historyTool = Join-Path $historyTools 'Get-LlmWikiTestPlan.ps1'
    $coldPlan = Get-FixturePlan $false
    $warmPlan = Get-FixturePlan $true
    if (($warmPlan.commands.command -join ',') -ne "node --test $oldTest" -or
        ($warmPlan | ConvertTo-Json -Depth 30 -Compress) -cne ($coldPlan | ConvertTo-Json -Depth 30 -Compress)) {
        throw 'A cached MCP plan changed the selected checks.'
    }
    $reworded = 'Проверить "генератор" и набор файлов'
    $sameRules = Get-FixturePlan $true @{ Objective = $reworded }
    $coldPlan.intent = $reworded
    if (($sameRules | ConvertTo-Json -Depth 30 -Compress) -cne ($coldPlan | ConvertTo-Json -Depth 30 -Compress)) {
        throw 'A reworded MCP request lost the current intent or changed the plan.'
    }
    $planCache = Join-Path $historyFixture '.git/llm-wiki/query-cache/test-plan'
    $pendingFile = @(Get-ChildItem -LiteralPath $planCache -Filter '*.json')[0].FullName
    foreach ($broken in @('{}', '{"intent":null,"commands":[{"status":"satisfied"}]}')) {
        [IO.File]::WriteAllText($pendingFile, $broken)
        if ((Get-FixturePlan $false).commands[0].status -ne 'pending') { throw 'A malformed cache entry supplied evidence.' }
    }
    $null = Get-FixturePlan $false @{ Compact = $true; Objective = 'Check generator' }
    $compactHit = Get-FixturePlan $true @{ Compact = $true; Objective = $reworded }
    if (-not $compactHit.compact -or $compactHit.PSObject.Properties['intent']) {
        throw 'Reusing an MCP plan changed the compact response shape.'
    }
    $bug = Get-FixturePlan $false @{ Objective = 'Fix generator output' }
    $translatedBug = Get-FixturePlan $true @{ Objective = 'Исправить генератор' }
    if ('bug-diagnosis' -notin $bug.scenarios.id -or 'bug-diagnosis' -notin $translatedBug.scenarios.id -or
        $translatedBug.intent -cne 'Исправить генератор') { throw 'The MCP cache mixed up bug scenarios or echoed a previous request.' }
    foreach ($objective in @('retry', 'database', 'database dashboard', 'active sessions', 'repository root',
        'audit architecture privacy security')) {
        $null = Get-FixturePlan $false @{ Objective = $objective }
    }
    foreach ($entry in Get-ChildItem -LiteralPath $planCache -Filter '*.json') {
        if ([IO.File]::ReadAllText($entry.FullName) -match 'Fix generator output|Check generator|Исправить генератор') {
            throw 'A shared pending plan retained request text.'
        }
    }
    $null = Get-FixturePlan $false @{ ChangedPath = @($oldSource, $crossSource) }
    $null = Get-FixturePlan $true @{ ChangedPath = @($crossSource, $oldSource) }
    $null = Get-FixturePlan $false @{ ProposedPath = @($crossSource) }
    $null = Get-FixturePlan $false @{ ProposedPath = @($crossSource, $oldSource) }
    $null = Get-FixturePlan $true @{ ProposedPath = @($oldSource, $crossSource) }
    # Previous calls used a cold checkout. A partial publication cannot
    # authorize a cache hit or fill, even for a previously cached request.
    [IO.File]::WriteAllText((Join-Path $graph 'code-graph.sqlite'), '')
    $null = Get-FixturePlan $false
    $null = Get-FixturePlan $false
    [IO.File]::WriteAllText($marker, 'first')
    $null = Get-FixturePlan $false
    $null = Get-FixturePlan $true
    [IO.File]::WriteAllText($marker, 'other')
    $null = Get-FixturePlan $false
    $null = [IO.Directory]::CreateDirectory((Join-Path $historyFixture 'FoodDiary.Web.Client/node_modules'))
    if (-not (Get-FixturePlan $false).prerequisites.nodeDependencies.detected) { throw 'Cached stale Node dependencies.' }
    $null = Get-FixturePlan $true

    [IO.File]::WriteAllLines((Join-Path $historyFixture $oldTest), [string[]]@($testHeader, "import './unrelated.mjs';"))
    [IO.File]::WriteAllLines((Join-Path $historyFixture $newTest), [string[]]@($testHeader, $ownerImport))
    [IO.File]::WriteAllLines((Join-Path $historyFixture $crossTest), [string[]]@($testHeader, "import '../scripts/ai/unrelated.mjs';"))
    [IO.File]::WriteAllText((Join-Path $historyFixture $frontendPackagePath), '{"scripts":{"test:ci:app":"ng test food-diary-web-client --watch=false"}}')
    [IO.File]::WriteAllText((Join-Path $historyFixture $frontendWorkspacePath), $oldFrontendWorkspace.Replace('@angular/build:unit-test', 'current:test-builder'))
    foreach ($testPath in $historicalTests) { [IO.File]::Delete((Join-Path $historyFixture $testPath)) }
    [IO.File]::WriteAllText((Join-Path $historyFixture $newAngularTest), '')
    [IO.File]::WriteAllText((Join-Path $historyFixture $newBackendProject), '')
    $dirtyPlan = Get-FixturePlan $false
    if (($dirtyPlan.commands.command -join ',') -ne "node --test $newTest") { throw 'A pending plan missed a new test.' }
    $null = Get-FixturePlan $true
    & {
        . (Join-Path $historyTools 'LlmWikiVerificationReceipts.ps1')
        $receiptRoot = Get-LlmWikiVerificationReceiptRoot $historyFixture
        $null = New-Item -ItemType Directory -Path $receiptRoot
        [IO.File]::WriteAllText((Join-Path $receiptRoot 'live-node.json'), ([ordered]@{
            schemaVersion = 1
            normalizedCommand = "node --test $oldTest"
            result = 'passed'
            durationSeconds = 1
            coverageScope = @($oldTest)
            recordedAtUtc = '2020-01-01T00:00:00Z'
            fingerprint = (Get-LlmWikiVerificationFingerprint $historyFixture).fingerprint
        } | ConvertTo-Json))
    }
    $null = Get-FixturePlan $false
    $historicalNodePlan = & $historyTool @toolingArguments -ChangedPath $oldSource -HeadRef $historyHead -Format Json | ConvertFrom-Json
    if (($historicalNodePlan.focusedTestFiles -join ',') -ne $oldTest -or
        ($historicalNodePlan.commands.command -join ',') -ne "node --test $oldTest") {
        throw 'Historical Node discovery used live directory entries or modified test bytes.'
    }
    $crossHistoryPlan = & $historyTool @toolingArguments -HeadRef $historyHead -ChangedPath $crossSource -Format Json | ConvertFrom-Json
    $crossWorktreePlan = & $historyTool @toolingArguments -ChangedPath $crossSource -Format Json | ConvertFrom-Json
    if (($crossHistoryPlan.commands.command -join ',') -ne "node --test $crossTest" -or
        $crossTest -in @($crossWorktreePlan.focusedTestFiles)) {
        throw 'Cross-directory Node discovery did not use the selected revision of the import.'
    }
    if ($historicalNodePlan.commands[0].status -ne 'pending' -or $null -ne $historicalNodePlan.commands[0].receipt) {
        throw 'Historical plan reused verification receipts from the worktree.'
    }
    $historicalExecutedPlan = & $historyTool @toolingArguments -ChangedPath $oldSource -HeadRef $historyHead -ExecutedCheck "node --test $oldTest" -Format Json | ConvertFrom-Json
    if ($historicalExecutedPlan.commands[0].status -ne 'pending' -or $null -ne $historicalExecutedPlan.commands[0].receipt) {
        throw 'Historical plan accepted request-scoped checks from the worktree.'
    }
    $newOnlyPlan = & $historyTool @toolingArguments -ChangedPath $newTest -HeadRef $historyHead -Format Json | ConvertFrom-Json
    if ($newTest -in @($newOnlyPlan.focusedTestFiles) -or @($newOnlyPlan.commands).Count -gt 0) {
        throw 'A Node test missing from the selected revision was recommended explicitly.'
    }
    $liveReceiptPlan = & $historyTool @toolingArguments -ChangedPath $oldTest -Format Json | ConvertFrom-Json
    if ($liveReceiptPlan.commands[0].status -ne 'satisfied' -or -not $liveReceiptPlan.commands[0].receipt.fingerprint) {
        throw 'Live test plan stopped reusing valid worktree verification receipts.'
    }
    $liveNodePlan = & $historyTool @toolingArguments -ChangedPath $oldSource -ExecutedCheck "node --test $newTest" -Format Json | ConvertFrom-Json
    if (($liveNodePlan.focusedTestFiles -join ',') -ne $newTest) { throw 'Live Node discovery stopped using worktree files.' }
    if ($liveNodePlan.commands[0].status -ne 'satisfied' -or $liveNodePlan.commands[0].receipt.source -ne 'executedChecks') {
        throw 'Live test plan stopped accepting request-scoped executed checks.'
    }
    $historicalAngularPlan = & $historyTool @toolingArguments -HeadRef $historyHead -ChangedPath @($oldAngularTest, $newAngularTest) -Format Json | ConvertFrom-Json
    if (($historicalAngularPlan.focusedTestFiles -join ',') -ne $oldAngularTest -or
        ($historicalAngularPlan.commands.command -join ',') -ne 'cd FoodDiary.Web.Client && npm run test:ci -- food-diary-web-client --include=src/app/history.spec.ts') {
        throw 'Historical Angular planning used live test files or an npm script or builder from the worktree.'
    }
    $historicalBackendPlan = & $historyTool @toolingArguments -HeadRef $historyHead -ChangedPath $oldBackendTest -Format Json | ConvertFrom-Json
    if (($historicalBackendPlan.commands.command -join ',') -ne "dotnet test $oldBackendProject --no-restore") {
        throw 'Historical .NET planning did not use the owning project in the selected revision.'
    }
    $historicalBrowserPlan = & $historyTool @toolingArguments -HeadRef $historyHead -ChangedPath $oldBrowserTest -Format Json | ConvertFrom-Json
    if (($historicalBrowserPlan.commands.command -join ',') -ne 'cd FoodDiary.Web.Client && npm run test:e2e:client:smoke -- e2e/client-smoke/history.spec.ts') {
        throw 'Historical Playwright planning did not verify its spec and npm script in the selected revision.'
    }
    $unsupportedPlan = & $historyTool @toolingArguments -HeadRef $historyHead -ChangedPath $unsupportedAngularTest -Format Json | ConvertFrom-Json
    if (@($unsupportedPlan.commands).Count -gt 0 -or ($unsupportedPlan.warnings -join ' ') -notmatch 'No verified Angular test runner') {
        throw 'A historical Angular spec with no verified runner did not produce an explicit warning.'
    }
    $liveIdentityPath = Join-Path $historyFixture 'FoodDiary.Web.Client/src/app/interceptor/auth.interceptor.ts'
    $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($liveIdentityPath))
    [IO.File]::WriteAllText($liveIdentityPath, 'export const currentOnly = true;')
    $historicalIntentArguments = @{} + $toolingArguments
    $historicalIntentArguments.DiffInput = [pscustomobject]@{
        scopes = @('Tooling', 'Frontend', 'Tests')
        modules = @()
        focusedTests = @()
        recommendedChecks = @()
        changedPaths = @($oldTest, $oldAngularTest, $oldBackendTest)
    }
    foreach ($intent in @('Fix active sessions', 'Audit the whole repository for reliability, security, and architecture')) {
        $pinnedScopePlan = & $historyTool @historicalIntentArguments -HeadRef $historyHead -Intent $intent -Format Json | ConvertFrom-Json
        $changedTests = @($pinnedScopePlan.focusedTestDetails | Where-Object reason -eq 'changed-test' | ForEach-Object path)
        if (@($historicalIntentArguments.DiffInput.changedPaths | Where-Object { $_ -notin $changedTests }).Count -gt 0) {
            throw "Intent '$intent' suppressed the selected revision's changed tests."
        }
    }
    # A full changed-test selection can skip scanning tests, but must preserve
    # real production consumers, even a reference found only in generated code.
    $editedTests = @('Tooling/tests/History.Tests/A.cs', 'Tooling/tests/History.Tests/B.cs')
    $files = @{
        'Contracts/Change.cs' = 'public class ChangedContract { }'
        'Owner/Owner.csproj' = '<Project />'
        'Owner/A.cs' = '// ChangedContract'
        'Owner/B.cs' = 'class Consumer : ChangedContract { }'
        'Owner/C.cs' = 'class Another : ChangedContract { }'
        'Owner/Child/Child.csproj' = '<Project />'
        'Owner/Child/Only.Designer.cs' = 'class Generated : ChangedContract { }'
        'Other/Other.csproj' = '<Project />'
        'Other/Sample.cs' = 'class Sample { string text = "ChangedContract"; }'
        'Tooling/tests/History.Tests/ConsumerTests.cs' = 'class ConsumerTests : ChangedContract { }'
    }
    foreach ($path in $editedTests) { $files[$path] = '' }
    foreach ($entry in $files.GetEnumerator()) {
        $file = Join-Path $historyFixture $entry.Key
        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
        [IO.File]::WriteAllText($file, $entry.Value)
    }
    git -C $historyFixture add -- Contracts Owner Other Tooling/tests
    if ($LASTEXITCODE -ne 0) { throw 'Could not stage the consumer fixture.' }
    $scope = @('Contracts/Change.cs') + $editedTests + $editedTests[0]
    $planOptions = @{
        DiffInput = [pscustomobject]@{ scopes = @('Backend', 'Tests'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = $scope }
        PolicyInput = [pscustomobject]@{ matchedRules = @(); reviewObligations = @(); requiredChecks = @(
            [pscustomobject]@{ id = 'guard'; command = 'dotnet build FoodDiary.slnx'; sourceRule = 'test' }
        ) }
        ChangedPath = $scope
        Intent = 'check duplicate replay'
        NoBaseline = $true
        Format = 'Json'
    }
    $fullTrace = @(& $historyTool @planOptions -Limit 2 -Verbose 4>&1)
    $timings = @($fullTrace | Where-Object { $_ -is [System.Management.Automation.VerboseRecord] }) -join ' '
    $fullPlan = $fullTrace | Where-Object { $_ -isnot [System.Management.Automation.VerboseRecord] } | ConvertFrom-Json
    $openPlan = & $historyTool @planOptions -Limit 3 | ConvertFrom-Json
    $consumers = @($fullPlan.commands | Where-Object source -eq 'consumer-graph' | ForEach-Object commandEvidence)
    $openConsumers = @($openPlan.commands | Where-Object source -eq 'consumer-graph' | ForEach-Object commandEvidence)
    $expectedConsumers = @('Owner/Child/Child.csproj', 'Owner/Owner.csproj') -join '|'
    if ($timings -notmatch 'phase=changed-tests-fill-limit ' -or $timings -notmatch 'phase=consumer-git-search ' -or
        $timings -match 'phase=(native-test-scan|test-source-inventory)' -or
        ($fullPlan.focusedTestFiles -join '|') -ne ($editedTests -join '|') -or
        $openPlan.focusedTestFiles.Count -ne 3 -or ($openPlan.focusedTestFiles[0..1] -join '|') -ne ($editedTests -join '|') -or
        $fullPlan.commands.id -notcontains 'guard' -or ($consumers -join '|') -ne $expectedConsumers -or
        ($openConsumers -join '|') -ne $expectedConsumers) {
        throw 'Filling the test limit must skip only optional test discovery and retain policy and consumer checks.'
    }
    # Inject deterministic I/O failures into this disposable checkout only.
    [IO.File]::AppendAllText((Join-Path $historyTools 'LlmWikiVerificationReceipts.ps1'), @'

function Get-LlmWikiVerificationReceipts([string]$RepositoryRoot, [ref]$QueryWorkspaceOut) {
    $readProbe.attempts++
    if ($readProbe.attempts -le $readProbe.failures) { throw [IO.IOException]::new('receipt probe', $readProbe.code) }
}
'@)
    foreach ($case in @(
        @{ code = 0x80070020; failures = 1; expected = 2 }
        @{ code = 0x80070020; failures = 2; expected = 2 }
        @{ code = 0x80070005; failures = 1; expected = 1 }
    )) {
        $readProbe = @{ code = $case.code; failures = $case.failures; attempts = 0 }
        $failed = $false
        try { $null = & $historyTool -ChangedPath $oldTest -NoBaseline -Format Json -McpScopedPlan }
        catch {
            if ($_.Exception.GetBaseException().HResult -ne $case.code) { throw }
            $failed = $true
        }
        if ($failed -ne ($case.failures -ge $case.expected) -or $readProbe.attempts -ne $case.expected) {
            throw 'Planner must retry a sharing violation exactly once and propagate persistent or unrelated errors.'
        }
    }
} finally {
    if (Test-Path -LiteralPath $historyFixture -PathType Container) { Remove-Item -LiteralPath $historyFixture -Recurse -Force }
}
$styleOnlyPlan = & $tool -ChangedPath 'FoodDiary.Web.Client/src/app/features/statistics/components/statistics-nutrition-trend-card/statistics-nutrition-trend-card.scss' -Intent 'Fix spacing in the existing statistics card' -NoBaseline -Format Json | ConvertFrom-Json
if (@($styleOnlyPlan.focusedTestFiles | Where-Object { $_ -match '\.cs$' }).Count -gt 0) { throw 'A stylesheet-only plan included unrelated backend tests.' }
if (@($styleOnlyPlan.commands | Where-Object { $_.id -eq 'frontend-verify' -and $_.priority -eq 'required' }).Count -gt 0) { throw 'Stylesheet iteration required the full publication frontend suite.' }
$webmcpPlan = & $tool -ChangedPath 'FoodDiary.Web.Client/projects/fd-webmcp/src/lib/webmcp-browser.spec.ts' -NoBaseline -Format Json | ConvertFrom-Json
if (@($webmcpPlan.commands | Where-Object { $_.source -eq 'focused-test' -and $_.command -match 'npm run test:ci:webmcp -- --include=projects/fd-webmcp/' }).Count -ne 1 -or
    @($webmcpPlan.commands | Where-Object { $_.command -match 'test:ci:app.*projects/fd-webmcp/' }).Count -gt 0) { throw 'WebMCP library tests were assigned to the application test runner.' }
$mixedFrontendPlan = & $tool -ChangedPath @('FoodDiary.Web.Client/projects/fd-webmcp/src/lib/webmcp-browser.spec.ts','FoodDiary.Web.Client/src/app/theme/app-theme.config.spec.ts') -NoBaseline -Format Json | ConvertFrom-Json
$mixedFocused = @($mixedFrontendPlan.commands | Where-Object source -eq 'focused-test')
if ($mixedFocused.Count -lt 2 -or @($mixedFocused.id | Sort-Object -Unique).Count -ne $mixedFocused.Count) { throw 'Distinct frontend owners received duplicate focused check IDs.' }
$browserPlan = & $tool -ChangedPath 'FoodDiary.Web.Client/e2e/client-smoke/auth-recovery.spec.ts' -NoBaseline -Format Json | ConvertFrom-Json
if (@($browserPlan.commands | Where-Object { $_.command -match 'test:e2e:client:smoke -- e2e/client-smoke/auth-recovery.spec.ts' }).Count -ne 1 -or
    @($browserPlan.commands | Where-Object { $_.command -match 'test:ci:app.*e2e/' }).Count -gt 0) { throw 'Playwright tests were assigned to the Angular component runner.' }
$rankingPolicy = & (Join-Path $PSScriptRoot 'Test-LlmWikiChangePolicy.ps1') -ChangedPath '.llm-wiki/policies/context-search-ranking.json' -Format Json | ConvertFrom-Json
if (@($rankingPolicy.requiredChecks | Where-Object { $_.command -match 'dotnet test .*FoodDiary.Development.Mcp.Tests.*FullyQualifiedName~SqliteWikiContextSearchTests' }).Count -ne 1) { throw 'Ranking policy verification omitted the .NET reader negative-case tests.' }
$ordinaryPolicy = & (Join-Path $PSScriptRoot 'Test-LlmWikiChangePolicy.ps1') -ChangedPath 'FoodDiary.Web.Client/src/app/features/statistics/components/statistics-nutrition-trend-card/statistics-nutrition-trend-card.scss' -Format Json | ConvertFrom-Json
if ('wiki-ranking-reader-tests' -in @($ordinaryPolicy.requiredChecks.id)) { throw 'An unrelated visual change selected the ranking-reader gate.' }
$frontendPath = 'FoodDiary.Web.Client/src/app/features/dashboard/pages/dashboard.ts'
$frontendDiff = & (Join-Path $PSScriptRoot 'Get-LlmWikiDiffContext.ps1') -ChangedPath $frontendPath -Format Json | ConvertFrom-Json
$frontendPolicy = & (Join-Path $PSScriptRoot 'Test-LlmWikiChangePolicy.ps1') -ChangedPath $frontendPath -Format Json | ConvertFrom-Json
$frontendImpact = & (Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1') -Action task-brief-impact -ChangedPath $frontendPath -SkipRefresh -Format Json | ConvertFrom-Json
if (-not $frontendImpact.ready) { throw 'Frontend impact fixture is not ready.' }
$frontendPlanArguments = @{ Intent = 'Update dashboard behavior'; DiffInput = $frontendDiff; PolicyInput = $frontendPolicy; Format = 'Json'; NoBaseline = $true }
# Capture verbose diagnostics separately from the structured response. Supplying a
# diff avoids the plan cache, so these assertions exercise the lookup decision.
$frontendTrace = @(& $tool @frontendPlanArguments -Verbose 4>&1)
$queriedFrontendPlan = $frontendTrace | Where-Object { $_ -is [string] } | ConvertFrom-Json
if (-not ($frontendTrace -match 'phase=frontend-contract-impact ')) { throw 'Dashboard must use the frontend consumer graph.' }
$backendOnly = @{} + $toolingArguments
$backendOnly.Remove('FrontendContractsInput')
$backendOnly.DiffInput = [pscustomobject]@{ scopes = @('Backend'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = @($handlerPath) }
$backendTrace = @(& $tool @backendOnly -ChangedPath $handlerPath -Format Json -Verbose 4>&1)
if (($backendTrace -match 'phase=frontend-contract-impact ') -or -not ($backendTrace -match 'phase=scope-frontend-and-symbols ')) {
    throw 'The backend handler must reach test discovery without querying the frontend contract index.'
}
$mixedScope = @{} + $backendOnly
$mixedScope.DiffInput = [pscustomobject]@{ scopes = @('Backend', 'Frontend'); modules = @(); focusedTests = @(); recommendedChecks = @(); changedPaths = @($handlerPath, $frontendPath) }
$mixedTrace = @(& $tool @mixedScope -ChangedPath $handlerPath,$frontendPath -Format Json -Verbose 4>&1)
if (-not ($mixedTrace -match 'phase=frontend-contract-impact ')) { throw 'Mixed plans must keep the frontend consumer lookup.' }
# Check the scheduling boundary without a machine-dependent timing threshold.
$phases = @($mixedTrace | Where-Object { $_ -is [System.Management.Automation.VerboseRecord] } |
    ForEach-Object { if ($_.Message -match '^Test plan phase=(\S+) ') { $Matches[1] } })
if ('test-source-inventory' -notin $phases) {
    $start = [array]::IndexOf($phases, 'native-test-scan-start')
    $join = [array]::IndexOf($phases, 'native-test-scan-wait-and-merge')
    foreach ($phase in 'change-policy', 'frontend-contract-impact', 'consumer-git-search') {
        $position = [array]::IndexOf($phases, $phase)
        if ($start -lt 0 -or $position -le $start -or $position -ge $join) {
            throw "Expected '$phase' between native scan launch and result collection. Actual phases: $phases"
        }
    }
}
$reusedFrontendPlan = & $tool @frontendPlanArguments -FrontendContractsInput $frontendImpact.groups.frontendContract | ConvertFrom-Json
$bugPlanArguments = @{} + $frontendPlanArguments
$bugPlanArguments.Intent = 'Fix dashboard behavior regression'
$bugPlan = & $tool @bugPlanArguments -FrontendContractsInput $frontendImpact.groups.frontendContract | ConvertFrom-Json
foreach ($scenarioId in @('bug-diagnosis', 'regression-red-green')) {
    if ($scenarioId -notin @($bugPlan.scenarios | ForEach-Object id) -or $scenarioId -in @($reusedFrontendPlan.scenarios | ForEach-Object id)) {
        throw "Bug-only scenario $scenarioId was omitted or leaked into ordinary feature verification."
    }
}
if (@($bugPlan.commands).Count -ne @($reusedFrontendPlan.commands).Count) { throw 'Bug diagnosis prompts added unconditional execution commands.' }
if (($queriedFrontendPlan | ConvertTo-Json -Depth 20 -Compress) -cne ($reusedFrontendPlan | ConvertTo-Json -Depth 20 -Compress)) {
    throw 'Sharing the scoped frontend impact changed the complete test plan.'
}
# An external template has two real consumer tests and no sibling spec. Compare
# the combined selection to the explicit diff fallback without a timing limit.
$templatePath = 'FoodDiary.Web.Client/src/app/components/shared/active-filters/active-filters.html'
$templateArguments = @{ ChangedPath = $templatePath; Format = 'Json'; NoBaseline = $true; SkipQueryCache = $true }
$templateDiff = & (Join-Path $PSScriptRoot 'Get-LlmWikiDiffContext.ps1') -ChangedPath $templatePath -Projection TestPlan -Format Json | ConvertFrom-Json
$separatePlan = & $tool @templateArguments -DiffInput $templateDiff
$combinedTrace = @(& $tool @templateArguments -Verbose 4>&1)
$combinedPlan = $combinedTrace | Where-Object { $_ -is [string] }
if ($combinedTrace -match 'phase=frontend-contract-impact ' -or $combinedPlan -cne $separatePlan) {
    throw 'The combined test plan repeated the frontend impact query or changed the plan.'
}
$templateConsumers = @((($combinedPlan | ConvertFrom-Json).focusedTestDetails | Where-Object reason -eq 'direct-component-consumer').path)
foreach ($spec in @('meals/pages/list/meal-list.spec.ts', 'recipes/pages/list/recipe-list.spec.ts')) {
    if ("FoodDiary.Web.Client/src/app/features/$spec" -notin $templateConsumers) { throw "Template plan lost the consumer $spec." }
}
# These two fixed guardrails use the graph prepared for this suite.
$scriptPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') -ProposedPath '.llm-wiki/tools/Write-LlmWikiContextEvaluationSnapshot.ps1' -SkipRefresh -Format Json | ConvertFrom-Json
if ('.llm-wiki/tools/Test-LlmWikiContextEvaluationSnapshot.ps1' -notin $scriptPlan.required) { throw 'Fast plan lost the PowerShell companion test.' }
$ciPlan = & $tool -ChangedPath '.github/workflows/ci-tests.yml' -Format Json | ConvertFrom-Json
if ('Tooling/tests/FoodDiary.ArchitectureTests/BuildWorkflowGuardrailTests.cs' -notin $ciPlan.focusedTestFiles -or
    @($ciPlan.commands | Where-Object { $_.command -match 'FullyQualifiedName~BuildWorkflowGuardrailTests' -and $_.priority -eq 'required' }).Count -ne 1) {
    throw 'CI workflow changes must select their architecture guardrail and runnable command.'
}
$ciFastPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') -ChangedPath '.github/workflows/ci-tests.yml' -SkipRefresh -Format Json | ConvertFrom-Json
if ('Tooling/tests/FoodDiary.ArchitectureTests/BuildWorkflowGuardrailTests.cs' -notin $ciFastPlan.required) {
    throw 'Fast CI test plan dropped the required workflow guardrail.'
}
$changedPaths = @(
    'FoodDiary.Application.Cycles/Commands/UpdateMenstrualEpisode/UpdateMenstrualEpisodeCommand.cs'
    'FoodDiary.Domain/Entities/Tracking/MenstrualEpisode.cs'
    'FoodDiary.Presentation.Api/Features/Cycles/Requests/UpdateMenstrualEpisodeHttpRequest.cs'
    'FoodDiary.Web.Client/src/app/features/cycle-tracking/api/cycles.service.ts'
)
$plan = & (Join-Path $PSScriptRoot 'Get-LlmWikiTestPlan.ps1') `
    -Intent 'Edit menstrual episode history' `
    -ChangedPath $changedPaths `
    -Format Json | ConvertFrom-Json

$ids = @($plan.commands | ForEach-Object { [string]$_.id })
if ($ids.Count -ne @($ids | Sort-Object -Unique).Count) {
    throw "Test-plan command IDs are not unique: $($ids -join ', ')."
}
$unrelated = @($plan.focusedTestFiles | Where-Object {
    $_ -match '/features/(?:dashboard|dietologist)/'
})
if ($unrelated.Count -gt 0) {
    throw "Unrelated cross-feature frontend tests leaked into the cycle plan: $($unrelated -join ', ')."
}
$cycleTests = @($plan.focusedTestFiles | Where-Object { $_ -match '(?i)cycle|menstrual' })
if ($cycleTests.Count -eq 0) {
    throw 'Cycle test-plan precision regression found no cycle-focused tests.'
}

$coveredPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiTestPlan.ps1') `
    -Intent 'Edit menstrual episode history' `
    -ChangedPath $changedPaths `
    -ExecutedCheck 'cd FoodDiary.Web.Client && npm run verify' `
    -Format Json | ConvertFrom-Json
$focusedFrontend = @($coveredPlan.commands | Where-Object id -eq 'focused-frontend')[0]
if ($null -eq $focusedFrontend -or $focusedFrontend.status -ne 'satisfied' -or
    $focusedFrontend.receipt.source -ne 'executedChecksCoverage') {
    throw 'Full frontend verification did not satisfy the focused frontend test command.'
}

# The CLI just populated a disk entry for the same arguments. The MCP bridge
# must recompute when executed checks are supplied and preserve their coverage.
$requestFile = [IO.Path]::GetTempFileName()
try {
    $request = @{ schemaVersion = 1; arguments = @{
        Objective = 'Edit menstrual episode history'
        ChangedPath = $changedPaths
        ExecutedCheck = @('cd FoodDiary.Web.Client && npm run verify')
        Format = 'Json'
    } }
    [IO.File]::WriteAllText($requestFile, ($request | ConvertTo-Json -Depth 5))
    $bridge = Join-Path $PSScriptRoot 'Invoke-LlmWikiMcpCommand.ps1'
    $output = & {
        # Full requests omit Fast, including in a strict parent session.
        Set-StrictMode -Version Latest
        & $bridge -Command test-plan -RequestFile $requestFile -WikiPath (Join-Path $PSScriptRoot '../wiki.ps1') -Verbose 4>&1
    }
    $timings = @($output | Where-Object { $_ -is [System.Management.Automation.VerboseRecord] })
    $actual = $output | Where-Object { $_ -is [string] } | ConvertFrom-Json
    if (-not ($timings -match 'skipped the PowerShell response cache') -or -not ($timings -match 'phase=rank-checks-and-serialize') -or
        ($actual | ConvertTo-Json -Depth 30 -Compress) -cne ($coveredPlan | ConvertTo-Json -Depth 30 -Compress)) {
        throw 'MCP must bypass cached plans for executed checks and preserve the CLI check coverage.'
    }
} finally {
    [IO.File]::Delete($requestFile)
}

Write-Host "LLM Wiki test-plan precision passed: $($ids.Count) unique command IDs, $($cycleTests.Count) cycle-focused tests."

$idempotencyPlan = & $tool `
    -Intent 'Harden billing renewal idempotency and retry behavior' `
    -ProposedPath 'Modules/Billing/Application/Commands/RenewDueSubscriptions/RenewDueSubscriptionsCommandHandler.cs' `
    -NoBaseline `
    -Format Json | ConvertFrom-Json
if (@($idempotencyPlan.focusedTestFiles) -notcontains 'Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.RenewalAndAccessServiceTests.cs') {
    throw 'Planned idempotency work did not select the symbol-adjacent renewal tests.'
}
$rootPlan = & $tool `
    -Intent 'Replace fixed repository root parent traversal' `
    -ProposedPath '.llm-wiki/tools/Invoke-LlmWikiParallelSmoke.ps1' `
    -NoBaseline `
    -Format Json | ConvertFrom-Json
if (@($rootPlan.repositoryAntipatterns | Where-Object id -eq 'fixed-parent-repository-root').Count -lt 2) {
    throw 'Test plan did not discover repeated fixed-depth repository-root traversal.'
}
$repositoryPlan = & $tool `
    -ChangedPath 'Modules/Products/Infrastructure/Persistence/Products/ProductRepository.cs' `
    -Limit 15 `
    -Format Json | ConvertFrom-Json
$declaredTypeTest = @($repositoryPlan.focusedTestDetails | Where-Object {
    $_.path -eq 'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/PersistenceRepositoryCoverageIntegrationTests.cs'
})
if ($declaredTypeTest.Count -ne 1 -or $declaredTypeTest[0].reason -ne 'references-changed-declared-type') {
    throw 'A test referencing the changed repository type was displaced by common member-name matches.'
}

$moduleTestProject = 'Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FoodDiary.Modules.Fasting.Domain.Tests.csproj'
$moduleTestPlan = & $tool `
    -Intent 'Raise FoodDiary.Modules.Fasting.Domain statement coverage with module-owned contract tests' `
    -ProposedPath 'Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests' `
    -NoBaseline `
    -CompiledIndexSource Sqlite `
    -Format Json | ConvertFrom-Json
if (@($moduleTestPlan.plannedTestProjects) -notcontains $moduleTestProject) {
    throw 'A planned module-owned test directory did not resolve its test project.'
}
$moduleTestCommand = @($moduleTestPlan.commands | Where-Object {
    $_.command -eq "dotnet test $moduleTestProject --no-restore"
})
if ($moduleTestCommand.Count -ne 1 -or $moduleTestCommand[0].priority -ne 'required' -or
    $moduleTestCommand[0].source -ne 'planned-test-project') {
    throw 'A planned module-owned test project was not selected as a required focused command.'
}
if (@($moduleTestPlan.focusedTestFiles | Where-Object {
    $_ -like 'Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/*.cs' -or
    $_ -like 'Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/*/*.cs'
}).Count -eq 0) {
    throw 'A planned module-owned test directory did not expose its C# tests as focused files.'
}
Write-Host 'LLM Wiki test-plan semantic selection passed: planned symbols, idempotency tests, neighboring tests, and repeated antipatterns are visible.'

$assessmentPlan = & $tool `
    -Intent 'Независимый аудит всего проекта на уязвимости и проблемы.' `
    -NoBaseline `
    -Limit 12 `
    -Format Json | ConvertFrom-Json
if ($assessmentPlan.selectionMode -ne 'repository-assessment') {
    throw 'Repository audit test plan did not activate assessment selection.'
}
if (@($assessmentPlan.scenarios.id | Where-Object { $_ -like 'assessment-*' }).Count -lt 9 -or
    @($assessmentPlan.scenarios.id) -notcontains 'assessment-webhook-authenticity' -or
    @($assessmentPlan.scenarios.id) -notcontains 'assessment-migration-safety' -or
    @($assessmentPlan.scenarios.id) -notcontains 'assessment-deployment-supply-chain' -or
    @($assessmentPlan.scenarios.id) -notcontains 'assessment-dependency-inventory') {
    throw 'Repository audit test plan omitted one or more risk-lane scenarios.'
}
if (@($assessmentPlan.focusedTestFiles | Where-Object { $_ -match 'RedisIdempotencyConcurrency|SideEffectReliability|auth\.service\.spec' }).Count -lt 3) {
    throw 'Repository audit test plan omitted representative concurrency, reliability, or frontend tests.'
}
if (@($assessmentPlan.commands | Where-Object source -eq 'repository-assessment').Count -lt 3) {
    throw 'Repository audit test plan omitted repository-wide verification commands.'
}

$databasePlan = & $tool `
    -Intent 'Исправить индексы PostgreSQL и ускорить первый запрос дашборда' `
    -NoBaseline `
    -Format Json | ConvertFrom-Json
if (@($databasePlan.focusedTestFiles).Count -eq 0 -or
    @($databasePlan.focusedTestFiles) -notcontains 'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/QueryPlanIntegrationTests.cs') {
    throw 'Database/index intent produced an empty or non-provider-backed focused test plan.'
}
if (@($databasePlan.scenarios.id) -notcontains 'database-production-consumer' -or
    @($databasePlan.scenarios.id) -notcontains 'database-query-plan') {
    throw 'Database/index intent omitted production-consumer or query-plan validation.'
}
if (@($databasePlan.commands | Where-Object source -eq 'database-intent').Count -lt 2) {
    throw 'Database/index intent omitted EF model-sync or provider-backed verification commands.'
}

$databasePlanWithUnrelatedUiDiff = & $tool `
    -Intent 'Plan PostgreSQL indexes' `
    -NoBaseline `
    -DiffInput ([pscustomobject]@{
        changedPaths = @('FoodDiary.Web.Client/projects/fd-ui-kit/src/lib/button/fd-ui-button.ts')
        scopes = @('frontend')
        focusedTests = @()
        recommendedChecks = @()
        modules = @()
    }) `
    -PolicyInput ([pscustomobject]@{ matchedRules = @(); requiredChecks = @(); reviewObligations = @() }) `
    -Format Json | ConvertFrom-Json
if (@($databasePlanWithUnrelatedUiDiff.focusedTestFiles) -notcontains 'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/QueryPlanIntegrationTests.cs' -or
    @($databasePlanWithUnrelatedUiDiff.focusedTestFiles | Where-Object { $_ -like 'FoodDiary.Web.Client/*' }).Count -gt 0) {
    throw 'An unrelated UI diff displaced the intent-only PostgreSQL regression set.'
}

$sessionIntent = 'Управление активными пользовательскими сессиями и отзыв refresh-токенов'
$sessionJourney = & (Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1') `
    -Query $sessionIntent `
    -Format Json | ConvertFrom-Json
if (@($sessionJourney.journeys.id) -notcontains 'FD-AUTH') {
    throw 'Identity-session intent did not select the authentication product journey.'
}

$sessionBrief = & (Join-Path $PSScriptRoot 'Get-LlmWikiTaskBrief.ps1') `
    -Intent $sessionIntent `
    -CompiledIndexSource Sqlite `
    -SkipQueryCache `
    -SkipTestPlan `
    -Compact `
    -Format Json | ConvertFrom-Json
$requiredSessionScopes = @('Backend', 'Api', 'Frontend', 'Database', 'Tests')
if (@($requiredSessionScopes | Where-Object { $_ -notin @($sessionBrief.change.scopes) }).Count -gt 0) {
    throw 'Identity-session brief omitted one or more cross-layer scopes.'
}
if (@($sessionBrief.change.directModules | Where-Object { $_ -in @('Fasting', 'Meals') }).Count -gt 0) {
    throw 'Identity-session brief leaked unrelated fasting or meal-session modules.'
}
if (@($sessionBrief.analysis.inferredPaths) -notcontains 'Modules/Identity/Infrastructure/Persistence/Users/RefreshTokenSessionRepository.cs' -or
    @($sessionBrief.analysis.inferredPaths) -notcontains 'FoodDiary.Web.Client/src/app/features/profile/pages/user-manage-sections/security-card/user-manage-security-card.ts') {
    throw 'Identity-session brief omitted the reviewed persistence or frontend route.'
}

$sessionPlan = & $tool `
    -Intent $sessionIntent `
    -NoBaseline `
    -CompiledIndexSource Sqlite `
    -Limit 30 `
    -Format Json | ConvertFrom-Json
$requiredSessionScenarios = @(
    'session-user-scope'
    'session-current-preservation'
    'session-idempotent-revoke'
    'session-concurrent-refresh-revoke'
    'session-secret-minimization'
    'session-logout-server-revoke'
    'session-legacy-access-rollout'
)
if (@($requiredSessionScenarios | Where-Object { $_ -notin @($sessionPlan.scenarios.id) }).Count -gt 0) {
    throw 'Identity-session test plan omitted one or more security or rollout scenarios.'
}
if (@($sessionPlan.focusedTestFiles).Count -eq 0 -or
    @($sessionPlan.commands | Where-Object source -eq 'identity-session-intent').Count -lt 3) {
    throw 'Identity-session test plan omitted focused tests or cross-layer verification commands.'
}
$sessionApplicationProject = 'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/FoodDiary.Modules.Identity.Application.Tests.csproj'
if (-not (Test-Path (Join-Path $repositoryRoot $sessionApplicationProject)) -or
    @($sessionPlan.commands | Where-Object { $_.id -eq 'session-application-tests' -and $_.command -like "dotnet test $sessionApplicationProject *" }).Count -ne 1) {
    throw 'Identity-session test plan must run the owning module application tests.'
}

$sessionPrivacy = & (Join-Path $PSScriptRoot 'Find-LlmWikiSensitiveData.ps1') `
    -Query 'refresh token session' `
    -CompiledIndexSource Sqlite `
    -Format Json | ConvertFrom-Json
if (@($sessionPrivacy.handlingGuidance.persistedEvidence).Count -eq 0 -or
    @($sessionPrivacy.handlingGuidance.permissibleResponseMetadata).Count -eq 0 -or
    @($sessionPrivacy.handlingGuidance.prohibitedResponseOrTelemetry).Count -eq 0) {
    throw 'Session privacy guidance did not distinguish persisted, permissible, and prohibited data.'
}

Write-Host 'LLM Wiki identity-session routing passed: journey, scoped brief, test plan, and privacy guidance are grounded.'
