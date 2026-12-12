[CmdletBinding()]
param(
    [ValidateSet('All', 'Routing', 'RouteGuidance', 'Experience')]
    [string]$Group = 'All'
)

$ErrorActionPreference = 'Stop'
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
$smokeSandboxRoot = Get-LlmWikiSmokeSandboxRoot -RepositoryRoot $repositoryRoot
$smokeSandboxRelative = $smokeSandboxRoot.Substring($repositoryRoot.Length + 1).Replace('\', '/')
$failures = [Collections.Generic.List[string]]::new()
function Assert-Adaptive([bool]$Condition, [string]$Message) {
    if (-not $Condition) { $script:failures.Add($Message) }
}
function Get-AdaptiveIds([object[]]$Items) {
    @($Items | ForEach-Object { if ($null -ne $_ -and $_.PSObject.Properties['id']) { [string]$_.id } } | Where-Object { $_ })
}

$adaptiveTool = Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1'
if ($Group -in @('All', 'Routing', 'RouteGuidance')) {
    $facade = Join-Path $wikiRoot 'wiki.ps1'
    $workspace = "$smokeSandboxRelative/no-route-workspace-$([Guid]::NewGuid().ToString('N'))"
    $facadeArguments = @{ WorkspacePath = $workspace; NoBaseline = $true; Format = 'Json' }
    $intent = 'Fix quasar zephyr nimbus anomaly.'
    foreach ($action in @('next', 'status')) {
        try {
            $idle = & $facade $action @facadeArguments | ConvertFrom-Json
            $discovery = & $facade $action @facadeArguments -Intent $intent | ConvertFrom-Json
            Assert-Adaptive ($idle.state -eq 'idle' -and $discovery.profile -eq 'scope-discovery' -and
                $discovery.nextAction -match 'wiki\.ps1 research') "Facade $action did not give discovery guidance with only an intent."
        } catch {
            Assert-Adaptive $false "Facade $action crashed with only an intent: $($_.Exception.Message)"
        }
    }
    $changedTestPath = 'scripts/ai/task-runtime.test.mjs'
    $plannedSourcePath = '.llm-wiki/tools/Get-LlmWikiTaskBrief.ps1'
    foreach ($action in @('next', 'status')) {
        try {
            $changedOnly = & $facade $action @facadeArguments -Intent 'Fix Wiki task brief output' -ChangedPath $changedTestPath | ConvertFrom-Json
            Assert-Adaptive ($changedOnly.profile -eq 'test-only' -and $changedOnly.nextAction.Contains("-ChangedPath '$changedTestPath'")) "Facade $action lost the supplied change scope."
        } catch {
            Assert-Adaptive $false "Facade $action crashed with an explicit ChangedPath: $($_.Exception.Message)"
        }
        $changedOverPlanned = & $facade $action @facadeArguments -Intent 'Fix Wiki task brief output' -ChangedPath $changedTestPath -PlannedPath $plannedSourcePath | ConvertFrom-Json
        Assert-Adaptive ($changedOverPlanned.profile -eq 'test-only' -and $changedOverPlanned.nextAction.Contains("-ChangedPath '$changedTestPath'") -and
            -not $changedOverPlanned.nextAction.Contains($plannedSourcePath)) "Facade $action let the planned path replace an explicit changed path."
    }
    try {
        $referenceRoute = & $facade next @facadeArguments -Intent $intent -BaseRef 'HEAD' -HeadRef 'HEAD^{commit}' | ConvertFrom-Json
        Assert-Adaptive ($referenceRoute.nextAction.Contains("-BaseRef 'HEAD'") -and $referenceRoute.nextAction.Contains("-HeadRef 'HEAD^{commit}'")) 'Facade next omitted explicit revisions from its executable guidance.'
    } catch {
        Assert-Adaptive $false "Facade next crashed with explicit revisions: $($_.Exception.Message)"
    }
    try {
        $rangeArguments = @{ BaseRef = 'HEAD'; HeadRef = 'HEAD^{commit}'; NoBaseline = $true; Intent = $intent; Format = 'Json' }
        $ordinaryPlan = & $facade test-plan @rangeArguments | ConvertFrom-Json
        $fastPlan = & $facade test-plan @rangeArguments -Fast | ConvertFrom-Json
        Assert-Adaptive ($fastPlan.selectionMode -eq $ordinaryPlan.selectionMode -and
            @($fastPlan.focusedTestFiles).Count -eq @($ordinaryPlan.focusedTestFiles).Count) 'Fast facade planning did not preserve the explicit Git range.'
    } catch {
        Assert-Adaptive $false "Fast facade planning crashed with explicit revisions: $($_.Exception.Message)"
    }

    $loginStyle = 'FoodDiary.Web.Client/src/app/features/auth/pages/mobile-login/mobile-login.scss'
    foreach ($objective in @('Fix the login page button border radius', 'Adjust the login page button border radius')) {
        $route = & $adaptiveTool -Objective $objective -ProposedPath $loginStyle -Format Json | ConvertFrom-Json
        Assert-Adaptive ($route.workflowVariant -eq 'visual-tiny' -and $route.nextAction.id -eq 'visual-brief' -and
            (@(Get-AdaptiveIds @($route.stages | Where-Object required)) -join ',') -eq 'visual-brief,implementation,focused-verification,browser-evidence,completion' -and
            ($route.stages | Where-Object id -eq 'focused-verification').command -match 'stylelint' -and
            ($route.stages | Where-Object id -eq 'completion').command -match 'verify-strict-affected') "The visual route did not preserve focused browser and stylesheet verification: $objective"
    }
    $loginSources = @(
        'FoodDiary.Web.Client/src/app/interceptor/auth.interceptor.ts'
        'FoodDiary.Web.Client/src/app/features/auth/pages/mobile-login/mobile-login.ts'
    )
    foreach ($case in @(
        @{ objective = 'Fix the login button and revoke the refresh token when the session expires'; profile = 'critical' }
        @{ objective = 'Fix the login button and change the token behavior'; profile = 'critical' }
        @{ objective = 'Исправь CSS кнопки входа и отзывай токен обновления при истечении сессии'; profile = 'critical' }
        @{ objective = 'Revoke the refresh token when the session expires'; profile = 'critical' }
        @{ objective = 'Change the login button spacing'; profile = 'visual-ui-change' }
        @{ objective = 'Fix the login button spacing'; profile = 'visual-ui-change' }
        @{ objective = 'Fix the login button spacing without revoking refresh tokens'; profile = 'visual-ui-change' }
        @{ objective = 'Исправь CSS кнопки входа, не отзывая токены'; profile = 'visual-ui-change' }
        @{ objective = 'Исправь CSS кнопки входа, не отзывай токен'; profile = 'visual-ui-change' }
    )) {
        $route = & $adaptiveTool -Objective $case.objective -ProposedPath $loginSources -Format Json | ConvertFrom-Json
        $expectCritical = $case.profile -eq 'critical'
        Assert-Adaptive ($route.profile -eq $case.profile -and $route.requiresWorkspace -eq $expectCritical -and
            $route.requiresDecisionCheckpoint -eq $expectCritical -and
            ('independent-review' -in @(Get-AdaptiveIds $route.stages)) -eq $expectCritical) "The login route did not preserve the requested visual or authentication boundary: $($case.objective)"
    }

    $photoStyle = 'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result/ai-photo-result.scss'
    foreach ($scenario in @(
        @{ objective = 'Fix the border radius of the photo preview thumbnails'; upload = $false }
        @{ objective = 'Fix the border radius of the uploaded photo preview without uploading another photo'; upload = $false }
        @{ objective = 'Fix the border radius of preview thumbnails'; upload = $false }
        @{ objective = 'Fix the photo upload form border radius'; upload = $true }
        @{ objective = 'Исправить отображение формы загрузки фото'; upload = $true }
    )) {
        $route = & $adaptiveTool -Objective $scenario.objective -ProposedPath $photoStyle -Format Json | ConvertFrom-Json
        $browserEvidence = $route.stages | Where-Object id -eq 'browser-evidence'
        Assert-Adaptive ($browserEvidence.required -and (($browserEvidence.command -match 'visual-qa.*-FixturePath') -eq $scenario.upload)) "Browser guidance selected the wrong upload fixture requirement: $($scenario.objective)"
    }
    $photoTemplate = 'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result/ai-photo-result.html'
    $templateRoute = & $adaptiveTool -Objective 'Fix the border radius of the photo preview thumbnails' -ProposedPath $photoTemplate -Format Json | ConvertFrom-Json
    $verificationCommand = ($templateRoute.stages | Where-Object id -eq 'focused-verification').command
    $parseTokens = $null
    $parseErrors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseInput($verificationCommand, [ref]$parseTokens, [ref]$parseErrors)
    $commandNodes = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.CommandAst] }, $true))
    Assert-Adaptive ($parseErrors.Count -eq 0 -and $commandNodes.Count -ge 2 -and $commandNodes[0].Extent.Text -match 'wiki\.ps1 test-plan' -and
        @($commandNodes | Where-Object { $_.GetCommandName() -eq 'npm' -and $_.Extent.Text -match 'run build' }).Count -eq 1) 'Visual verification did not generate an executable frontend build after the test plan.'

    $loginController = 'Modules/Identity/Presentation/Features/Auth/Controllers/AuthSessionController.cs'
    $loginChange = & $adaptiveTool -Objective 'Fix the analyzer warning and change login behavior to reject expired credentials' -ProposedPath $loginController -Format Json | ConvertFrom-Json
    Assert-Adaptive ($loginChange.profile -eq 'critical' -and $loginChange.requiresWorkspace -and $loginChange.requiresDesign -and
        'checkpoint' -in @(Get-AdaptiveIds $loginChange.stages)) 'An analyzer warning hid an explicit critical login behavior change.'
    $graphChange = & $adaptiveTool -Objective 'Fix the CI warning by changing the module dependency graph' -ProposedPath 'docs/architecture/module-dependencies.json' -Format Json | ConvertFrom-Json
    Assert-Adaptive ($graphChange.profile -eq 'architectural' -and $graphChange.requiresWorkspace -and
        'checkpoint' -in @(Get-AdaptiveIds $graphChange.stages)) 'A CI warning hid a structural module graph change.'
    $analyzerChange = & $adaptiveTool -Objective 'Fix analyzer MA0004 diagnostic in one project' -ProposedPath 'Directory.Build.props' -Format Json | ConvertFrom-Json
    Assert-Adaptive ($analyzerChange.profile -eq 'maintenance' -and -not $analyzerChange.requiresWorkspace -and
        -not $analyzerChange.requiresDesign) 'Routine analyzer configuration lost the focused maintenance route.'
    Assert-Adaptive (-not $analyzerChange.requiresDecisionCheckpoint) 'A routine maintenance route advertises a design checkpoint it does not contain.'
    $authAnalyzerChange = & $adaptiveTool -Objective 'Fix the analyzer warning in authentication code by adding StringComparer.Ordinal' -ProposedPath $loginController -Format Json | ConvertFrom-Json
    Assert-Adaptive ($authAnalyzerChange.profile -eq 'maintenance' -and -not $authAnalyzerChange.requiresWorkspace) 'Referring to the existing auth code escalated an ordinary analyzer fix.'

    $compositionRoot = 'FoodDiary.Development.Mcp/Program.cs'
    foreach ($objective in @(
        'Fix MCP startup and remove dependency injection'
        'Исправить запуск MCP и убрать внедрение зависимостей'
        'Исправить запуск MCP и изменить внедрение зависимостей'
    )) {
        $route = & $adaptiveTool -Objective $objective -ProposedPath $compositionRoot -Format Json | ConvertFrom-Json
        Assert-Adaptive ($route.profile -eq 'architectural' -and $route.requiresWorkspace) "An explicit composition change lost architectural routing: $objective"
    }

    $apiSnapshot = 'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/openapi-auth-admin-contract.json'
    $snapshotRoute = & $adaptiveTool -Objective 'Add assertions to the auth OpenAPI contract snapshot' -ProposedPath $apiSnapshot -Format Json | ConvertFrom-Json
    Assert-Adaptive ($snapshotRoute.profile -ne 'test-only' -and $snapshotRoute.nextAction.id -ne 'coverage-brief') 'An API contract snapshot was treated as a test-only assertion.'

    $strykerConfig = 'Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/stryker-config.json'
    $mutationRoute = & $adaptiveTool -Objective 'Change which recipe mutations are covered by Stryker' -ProposedPath $strykerConfig -Format Json | ConvertFrom-Json
    $mutationVerification = $mutationRoute.stages | Where-Object id -eq 'targeted-verification'
    Assert-Adaptive ($mutationRoute.profile -eq 'maintenance' -and -not $mutationRoute.requiresDecisionCheckpoint -and
        $mutationVerification.required -and $mutationVerification.command -match 'node scripts/ai/verify-nutrition-mutation\.mjs' -and
        $mutationVerification.completionEvidence -match 'mutation thresholds') 'A Stryker configuration change did not require its owning mutation runner.'

    $powerShellTest = '.llm-wiki/tools/Test-LlmWikiAdaptiveWorkflow.ps1'
    $nativeRoute = & $adaptiveTool -Objective 'Add regression assertions for Wiki workflow routing' -ProposedPath $powerShellTest -Format Json | ConvertFrom-Json
    Assert-Adaptive ($nativeRoute.profile -eq 'test-only' -and $nativeRoute.nextAction.command -match 'wiki\.ps1 test-plan' -and
        $nativeRoute.nextAction.command -notmatch 'wiki\.ps1 coverage-plan') 'A native PowerShell test was sent to an unsupported coverage planner.'

    $nodeTest = 'scripts/ai/task-runtime.test.mjs'
    $dotnetTest = 'Tooling/tests/FoodDiary.Development.Mcp.Tests/ProtocolCompactionTests.cs'
    $angularTest = 'FoodDiary.Web.Client/src/app/features/dashboard/components/hydration-card/hydration-card.spec.ts'
    $testPaths = @($powerShellTest, $nodeTest, $dotnetTest, $angularTest)
    $mixedTests = & $adaptiveTool -Objective 'Add regression coverage for the existing test cases' -ProposedPath $testPaths -Limit 2 -Format Json | ConvertFrom-Json
    $commands = @($mixedTests.nextAction.command -split '; ')
    $focusedCommand = $commands | Where-Object { $_ -match 'wiki\.ps1 test-plan' }
    $coverageCommands = @($commands | Where-Object { $_ -match 'wiki\.ps1 coverage-plan' })
    Assert-Adaptive ($mixedTests.profile -eq 'test-only' -and $null -ne $focusedCommand -and
        @($testPaths | Where-Object { $focusedCommand.Contains($_) }).Count -eq $testPaths.Count) 'The output limit removed confirmed paths from the executable test-plan command.'
    Assert-Adaptive ($coverageCommands.Count -eq 2 -and
        @($coverageCommands | Where-Object { $_.Contains($dotnetTest) -and -not $_.Contains($angularTest) }).Count -eq 1 -and
        @($coverageCommands | Where-Object { $_.Contains($angularTest) -and -not $_.Contains($dotnetTest) }).Count -eq 1 -and
        @($coverageCommands | Where-Object { $_.Contains($nodeTest) -or $_.Contains($powerShellTest) }).Count -eq 0) 'Mixed native, Angular and .NET tests did not preserve their applicable coverage boundaries.'

    foreach ($entry in @(
        @{ objective = 'Correct a typo in the workflow example'; path = '.llm-wiki/workflows/adaptive-development.md' }
        @{ objective = 'Fix outdated login troubleshooting wording in the authentication runbook'; path = 'docs/ai/auth-storage-provider-ownership.md' }
    )) {
        $route = & $adaptiveTool -Objective $entry.objective -ProposedPath $entry.path -Format Json | ConvertFrom-Json
        Assert-Adaptive ($route.profile -eq 'tiny' -and $route.nextAction.id -eq 'documentation-brief' -and -not $route.requiresDesign -and
            -not $route.requiresWorkspace) "Prose copyediting inherited product design or critical workflow: $($entry.objective)"
    }

    $experienceFixture = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'experience-workspace-paths'
    $experienceTools = Join-Path $experienceFixture '.llm-wiki/tools'
    $relativeWorkspace = '.artifacts/llm-wiki/tasks/relative-or-absolute'
    $absoluteWorkspace = Join-Path $experienceFixture $relativeWorkspace
    try {
        $null = [IO.Directory]::CreateDirectory($experienceTools)
        $null = [IO.Directory]::CreateDirectory($absoluteWorkspace)
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Get-LlmWikiExperience.ps1') -Destination $experienceTools
        '{"objective":"Exercise workspace path normalization."}' | Set-Content -LiteralPath (Join-Path $absoluteWorkspace 'workspace.json')
        @'
param($Action, $WorkspacePath, $Format)
if ($Action -ne 'status' -or $WorkspacePath -cne '.artifacts/llm-wiki/tasks/relative-or-absolute') { throw 'Delivery did not receive the canonical relative workspace.' }
'{"valid":false,"assessment":{"objective":"Exercise workspace path normalization.","gates":[],"nextActions":["Run the focused tests."]}}'
'@ | Set-Content -LiteralPath (Join-Path $experienceTools 'Invoke-LlmWikiDeliveryWorkflow.ps1')
        $experience = Join-Path $experienceTools 'Get-LlmWikiExperience.ps1'
        foreach ($action in @('next', 'status')) {
            $relativeRoute = & $experience -Action $action -WorkspacePath $relativeWorkspace -Format Json | ConvertFrom-Json
            $absoluteRoute = & $experience -Action $action -WorkspacePath $absoluteWorkspace -Format Json | ConvertFrom-Json
            Assert-Adaptive ($relativeRoute.mode -eq 'governed-workspace' -and $absoluteRoute.mode -eq $relativeRoute.mode -and
                $absoluteRoute.nextAction -eq $relativeRoute.nextAction -and $absoluteRoute.sourceOfTruth -eq $relativeWorkspace) "Workspace $action changed when the working path was absolute."
        }
        $outsideWorkspace = Join-Path (Split-Path $experienceFixture -Parent) 'external-workspace'
        foreach ($outside in @($outsideWorkspace, '../external-workspace')) {
            $message = ''
            try { $null = & $experience -Action next -WorkspacePath $outside -Format Json } catch { $message = $_.Exception.Message }
            Assert-Adaptive ($message -match 'WorkspacePath must stay inside the repository') "Workspace next did not reject a path outside its repository: $outside"
        }
    } finally {
        if (Test-Path -LiteralPath $experienceFixture) {
            $ownedPath = (Resolve-Path -LiteralPath $experienceFixture).Path
            if ([IO.Path]::GetDirectoryName($ownedPath) -cne $smokeSandboxRoot) { throw 'Workspace path fixture escaped its owned sandbox.' }
            Remove-Item -LiteralPath $ownedPath -Recurse -Force
        }
    }
}

$visualPaths = @(
    'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result/ai-photo-preview/ai-photo-preview.html'
    'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result/ai-photo-result.scss'
)
if ($Group -in @('All', 'Routing')) {
$toolingBugPath = '.llm-wiki/tools/Get-LlmWikiDiffContext.ps1'
$toolingBugObjectives = @(
    'Fix the Wiki path classifier for tooling scripts'
    'Fix the Wiki module ownership classifier for tooling scripts'
    'Fix the Wiki classifier for tooling scripts without changing module ownership'
)
foreach ($objective in $toolingBugObjectives) {
    $toolingBug = & $adaptiveTool -Objective $objective -ProposedPath $toolingBugPath -Format Json | ConvertFrom-Json
    Assert-Adaptive ($toolingBug.profile -eq 'bug' -and -not $toolingBug.requiresDesign -and -not $toolingBug.requiresWorkspace -and
        -not $toolingBug.requiresDecisionCheckpoint) "A grounded tooling fix received architecture ceremony: $objective"
    Assert-Adaptive ((@(Get-AdaptiveIds @($toolingBug.stages | Where-Object required)) -join ',') -eq 'bug-brief,implementation,focused-verification,completion' -and
        $toolingBug.nextAction.command -notmatch 'wiki\.ps1 trace') "A grounded tooling fix did not receive the compact bug route: $objective"
}

$mixedToolingPaths = @($toolingBugPath, 'FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs')
$combinedToolingBug = & $adaptiveTool -Objective 'Fix Wiki classification and development MCP test planning' -ProposedPath $mixedToolingPaths -Format Json | ConvertFrom-Json
Assert-Adaptive ($combinedToolingBug.profile -eq 'bug' -and -not $combinedToolingBug.requiresWorkspace -and
    -not $combinedToolingBug.requiresDesign -and $combinedToolingBug.nextAction.id -eq 'bug-brief') 'PowerShell and C# tooling paths lost their bounded bug route.'
$explicitToolingBoundary = & $adaptiveTool -Objective 'Fix the Wiki pipeline by moving module ownership to a new project' -ProposedPath $mixedToolingPaths -Format Json | ConvertFrom-Json
Assert-Adaptive ($explicitToolingBoundary.profile -eq 'architectural' -and $explicitToolingBoundary.requiresWorkspace) 'An explicit tooling ownership move lost architectural routing.'
$compositionRootChange = & $adaptiveTool -Objective 'Fix MCP startup and remove dependency injection' -ProposedPath @($toolingBugPath, 'FoodDiary.Development.Mcp/Program.cs') -Format Json | ConvertFrom-Json
Assert-Adaptive ($compositionRootChange.profile -eq 'architectural' -and $compositionRootChange.requiresWorkspace) 'An explicit removal of dependency injection lost architectural routing.'
$graphPolicy = & $adaptiveTool -Objective 'Fix an incorrect edge' -ProposedPath 'docs/architecture/module-dependencies.json' -Format Json | ConvertFrom-Json
Assert-Adaptive ($graphPolicy.profile -eq 'architectural' -and $graphPolicy.requiresDecisionCheckpoint) 'A real module graph change lost its path-grounded architectural policy.'
$mixedProductChange = & $adaptiveTool -Objective 'Fix the Wiki module ownership classifier for tooling scripts' -ProposedPath @(
    $toolingBugPath, 'Modules/Ai/Application/Services/OpenAiFoodService.cs'
) -Format Json | ConvertFrom-Json
Assert-Adaptive ($mixedProductChange.profile -eq 'architectural' -and $mixedProductChange.requiresWorkspace) 'A mixed product and tooling change used the tooling-only exception.'

$nodeTestPath = 'scripts/ai/task-runtime.test.mjs'
$nodeTestOnly = & $adaptiveTool -Objective 'Add focused regression coverage for local runtime prerequisites' -ProposedPath $nodeTestPath -Format Json | ConvertFrom-Json
Assert-Adaptive ($nodeTestOnly.profile -eq 'test-only' -and -not $nodeTestOnly.requiresWorkspace -and -not $nodeTestOnly.requiresDesign) 'A native Node test-only change required product feature ceremony.'
Assert-Adaptive ($nodeTestOnly.nextAction.command -match 'wiki\.ps1 test-plan' -and $nodeTestOnly.nextAction.command -notmatch 'wiki\.ps1 coverage-plan') 'Native Node tests did not use their supported test-plan runner.'
$nodeWithProducer = & $adaptiveTool -Objective 'Fix local runtime prerequisites and add focused regression coverage' -ProposedPath @(
    $nodeTestPath, 'scripts/ai/task-runtime.mjs'
) -Format Json | ConvertFrom-Json
Assert-Adaptive ($nodeWithProducer.profile -ne 'test-only') 'A native Node test with a runtime producer change used the test-only route.'

$developmentDependency = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') -Objective 'Fix a minimatch development dependency vulnerability by updating the lockfile; application behavior is unchanged' -ProposedPath 'FoodDiary.Web.Client/package.json','FoodDiary.Web.Client/package-lock.json' -Format Json | ConvertFrom-Json
Assert-Adaptive ($developmentDependency.profile -eq 'maintenance' -and -not $developmentDependency.requiresWorkspace -and -not $developmentDependency.requiresDesign) 'A development dependency lockfile fix received architectural/UI ceremony.'
$styleOnly = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') -Objective 'Fix spacing in the existing statistics card' -ProposedPath 'FoodDiary.Web.Client/src/app/features/statistics/components/statistics-nutrition-trend-card/statistics-nutrition-trend-card.scss' -Format Json | ConvertFrom-Json
Assert-Adaptive ($styleOnly.iterationCommand -match 'continue-ui' -and $styleOnly.iterationCommand -match 'VisualUiCompletion' -and $styleOnly.publicationCommand -match 'ui-finalize') 'Visual routing omitted the cheap iteration path or one-time publication finalization.'
Assert-Adaptive (@($styleOnly.stages | Where-Object { $_.id -eq 'browser-evidence' -and ($_.command -match 'FixturePath|upload fixture' -or $_.completionEvidence -match 'proves upload') }).Count -eq 0) 'A stylesheet-only browser check required an unrelated file-upload scenario.'
$adaptiveWorkflowSource = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1'))
Assert-Adaptive ($adaptiveWorkflowSource -match 'SkipTestPlan\s*=\s*\$true') 'Adaptive routing rebuilt focused test plans that its classification does not consume.'
$tiny = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Improve photo annotation visibility with clearer SVG connectors and point styling.' `
    -ProposedPath $visualPaths `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($tiny.profile -eq 'visual-ui-change') 'Bounded visual work did not receive the visual UI route.'
Assert-Adaptive (-not $tiny.requiresDesign -and -not $tiny.requiresWorkspace) 'Visual UI work retained heavyweight design or workspace requirements.'
Assert-Adaptive (@(Get-AdaptiveIds $tiny.stages) -notcontains 'independent-review') 'Visual UI work retained critical independent review.'
Assert-Adaptive (@($tiny.stages | Where-Object { $_.id -eq 'visual-brief' -and $_.command -match 'brief' -and $_.command -match 'Compact' -and $_.completionEvidence -match 'UI-kit' }).Count -eq 1) 'Visual UI work did not start with a compact ownership and design-system brief.'
Assert-Adaptive (@($tiny.stages | Where-Object { $_.id -eq 'completion' -and $_.command -match 'verify-strict-affected' }).Count -eq 1) 'Visual UI work did not select strict affected verification as its final local gate.'
Assert-Adaptive (@($tiny.stages | Where-Object { $_.id -eq 'completion' -and $_.completionEvidence -match 'full repository verification remains the CI gate' }).Count -eq 1) 'Visual UI work did not distinguish scoped strict completion from full CI verification.'
Assert-Adaptive (@($tiny.stages | Where-Object { $_.id -eq 'focused-verification' -and $_.command -match 'test-plan' -and $_.command -match 'npm run build' }).Count -eq 1) 'Visual UI work did not combine focused tests and build into one verification stage.'
Assert-Adaptive (@($tiny.stages | Where-Object required).Count -eq 5) 'Visual UI work exceeded its five-stage ceremony budget.'
Assert-Adaptive (@(Get-AdaptiveIds $tiny.stages) -notcontains 'acceptance') 'Visual UI work retained a separate acceptance ceremony instead of using the compact brief.'
Assert-Adaptive (@(Get-AdaptiveIds $tiny.stages) -contains 'browser-evidence') 'Visual UI work omitted browser evidence.'
Assert-Adaptive (@($tiny.stages | Where-Object { $_.id -eq 'browser-evidence' -and $_.purpose -notmatch 'desktop and mobile' -and $_.completionEvidence -match 'omitted viewports' }).Count -eq 1) 'Visual UI work still required unconditional desktop and mobile evidence.'
Assert-Adaptive (@($tiny.stages | Where-Object { $_.id -eq 'browser-evidence' -and $_.command -notmatch 'FixturePath' }).Count -eq 1) 'Photo annotation styling unexpectedly required a file upload.'
Assert-Adaptive ((@($tiny.stages | Where-Object id -eq 'browser-evidence')[0].order) -lt (@($tiny.stages | Where-Object id -eq 'completion')[0].order)) 'Visual UI work ran verify-fast before browser evidence.'
Assert-Adaptive ($tiny.ceremonyBudget.label -eq 'visual-focused') 'Visual UI work omitted its focused ceremony budget.'

$visualTiny = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Adjust the dashboard glass shape with CSS only.' `
    -ProposedPath 'FoodDiary.Web.Client/src/app/features/dashboard/components/hydration-card/hydration-card.scss' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($visualTiny.profile -eq 'visual-ui-change' -and $visualTiny.workflowVariant -eq 'visual-tiny') 'CSS-only work did not select the visual-tiny variant.'
Assert-Adaptive (@($visualTiny.stages | Where-Object { $_.id -eq 'visual-brief' -and $_.command -notmatch 'ui-trace' }).Count -eq 1) 'Visual-tiny work retraced an already grounded runtime owner.'
Assert-Adaptive (@($visualTiny.stages | Where-Object { $_.id -eq 'focused-verification' -and $_.command -match 'stylelint' -and $_.command -notmatch 'npm run build|test-plan' }).Count -eq 1) 'Visual-tiny work retained component-test or build ceremony during iteration.'

$localInteraction = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Add a 3 or 7 day period selector using local component state without changing API, routes, persistence, or public contracts.' `
    -ProposedPath @(
        'FoodDiary.Web.Client/src/app/features/dashboard/components/nutrition-weekly-trend-card/nutrition-weekly-trend-card.html',
        'FoodDiary.Web.Client/src/app/features/dashboard/components/nutrition-weekly-trend-card/nutrition-weekly-trend-card.ts',
        'FoodDiary.Web.Client/src/app/features/dashboard/components/nutrition-weekly-trend-card/nutrition-weekly-trend-card.spec.ts',
        'FoodDiary.Web.Client/assets/i18n/en/app.json',
        'FoodDiary.Web.Client/assets/i18n/ru/app.json'
    ) `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($localInteraction.profile -eq 'visual-ui-change') 'Local interaction inside an existing frontend component was elevated to feature.'
Assert-Adaptive (-not $localInteraction.requiresWorkspace) 'Local UI interaction with paired translations incorrectly required a governed workspace.'
Assert-Adaptive (@($localInteraction.stages | Where-Object { $_.id -eq 'journey-impact' -and $_.required }).Count -eq 0) 'Local component interaction retained required feature journey ceremony.'
Assert-Adaptive (@(Get-AdaptiveIds $localInteraction.stages) -notcontains 'design') 'Local component interaction retained feature design ceremony.'
Assert-Adaptive (@(Get-AdaptiveIds $localInteraction.stages) -contains 'focused-verification') 'Local component interaction omitted focused verification.'

$ungroundedInfrastructureBug = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix the cycle database read query because split-query loading is slow and duplicates related rows.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($ungroundedInfrastructureBug.profile -eq 'scope-discovery') 'Ungrounded database query bug was elevated before its paths and boundary were confirmed.'
Assert-Adaptive (@(Get-AdaptiveIds $ungroundedInfrastructureBug.stages) -contains 'scope-research') 'Ungrounded database query bug omitted compact scope research.'
Assert-Adaptive (@(Get-AdaptiveIds $ungroundedInfrastructureBug.stages) -notcontains 'design') 'Ungrounded database query bug required premature design ceremony.'

$groundedInfrastructureBug = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix the cycle database read query because split-query loading is slow and duplicates related rows.' `
    -ProposedPath @(
        'FoodDiary.Infrastructure/Persistence/Tracking/CycleRepository.cs',
        'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/PersistenceRepositoryCoverageIntegrationTests.cs'
    ) `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($groundedInfrastructureBug.profile -eq 'bug') 'Grounded data-query fix did not use the bounded bug route.'
Assert-Adaptive (@($groundedInfrastructureBug.stages | Where-Object id -eq 'bug-brief')[0].command -notmatch 'trace') 'Grounded repository query fix invoked handler trace despite explicit paths.'

$criticalIncident = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix an authentication bypass that allows unauthorized account access.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($criticalIncident.profile -eq 'critical') 'Explicit authentication bypass was incorrectly downgraded to scope discovery.'
Assert-Adaptive ($criticalIncident.workflowLevel -eq 'governed') 'Critical work did not expose the governed workflow level.'

$dockerMaintenance = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix the frontend Docker build by copying dependency manifests before npm ci.' `
    -ProposedPath 'FoodDiary.Web.Client/Dockerfile' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($dockerMaintenance.profile -eq 'maintenance' -and $dockerMaintenance.maintenanceKind -eq 'deployment-build-fix') 'Bounded Docker build fix did not use deployment maintenance routing.'
Assert-Adaptive ((@(Get-AdaptiveIds @($dockerMaintenance.stages | Where-Object required)) -join ',') -eq 'evidence-brief,implementation,targeted-verification,completion') 'Docker maintenance retained non-focused ceremony.'
Assert-Adaptive (@($dockerMaintenance.stages.command | Where-Object { $_ -match 'trace|research|design' }).Count -eq 0) 'Docker maintenance invoked heuristic application-flow discovery.'

$dependencyMaintenance = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix Storybook peer dependency compatibility reported by npm install.' `
    -ProposedPath @('FoodDiary.Web.Client/package.json', 'FoodDiary.Web.Client/package-lock.json', 'FoodDiary.Web.Client/.npmrc') `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($dependencyMaintenance.profile -eq 'maintenance' -and $dependencyMaintenance.maintenanceKind -eq 'dependency-compatibility') 'Storybook compatibility fix did not use dependency maintenance routing.'
Assert-Adaptive (@($dependencyMaintenance.stages | Where-Object { $_.id -eq 'evidence-brief' -and $_.command -match 'dependencies' }).Count -eq 1) 'Dependency maintenance omitted manifest analysis.'

$ciMaintenance = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix MA0002 CI diagnostics by adding StringComparer.Ordinal at the reported call sites.' `
    -ProposedPath @('FoodDiary.Application/OpenFoodFacts/Services/OpenFoodFactsCachedProductSearch.cs', 'FoodDiary.Infrastructure/Persistence/OpenFoodFacts/OpenFoodFactsProductCacheRepository.cs') `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($ciMaintenance.profile -eq 'maintenance' -and $ciMaintenance.maintenanceKind -eq 'ci-fix') 'Path-grounded analyzer diagnostics did not use CI maintenance routing.'
Assert-Adaptive (-not $ciMaintenance.requiresDesign -and -not $ciMaintenance.requiresWorkspace) 'CI maintenance retained governed ceremony.'

$runtimeOwner = & (Join-Path $PSScriptRoot 'Get-LlmWikiFrontendRuntimeOwner.ps1') `
    -Query 'Improve AI photo annotation layout on the dashboard result.' `
    -CandidatePath 'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result/ai-photo-preview/ai-photo-preview.html' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($runtimeOwner.confidence -eq 'high' -and @($runtimeOwner.owners).Count -eq 1) 'UI runtime trace did not identify one explicit render owner.'
Assert-Adaptive ($runtimeOwner.owners[0].class -eq 'AiPhotoPreviewComponent') 'UI runtime trace selected the wrong component owner.'
Assert-Adaptive (@($runtimeOwner.owners[0].renderChain.renderedBy) -contains 'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result/ai-photo-result.html') 'UI runtime trace omitted the parent result template.'
$inferredRuntimeOwner = & (Join-Path $PSScriptRoot 'Get-LlmWikiFrontendRuntimeOwner.ps1') `
    -Query 'Move annotation labels outside the AI photo result on dashboard.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (@($inferredRuntimeOwner.owners.class) -contains 'AiPhotoPreviewComponent') 'Query-only UI runtime trace omitted the rendered AI photo owner.'
Assert-Adaptive (@($inferredRuntimeOwner.owners.class) -notcontains 'DashboardWidgetHeaderComponent') 'Query-only UI runtime trace preferred a generic dashboard shell over AI photo owners.'

$metaVisual = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Improve visual UI routing without changing provider, privacy, security, contracts, or architecture.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (-not $metaVisual.scopeKnown -and $metaVisual.profile -ne 'critical') 'Ungrounded visual intent was elevated by negated boundary vocabulary.'
Assert-Adaptive (@($metaVisual.inferred.paths).Count -eq 0) 'Frontend vocabulary alone inferred unrelated runtime owners.'

$ungroundedUiSurface = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix disabled buttons and rounded corners in the authentication dialog.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($ungroundedUiSurface.profile -eq 'ui-discovery') 'Ungrounded local UI surface work was not routed to discovery-only.'
Assert-Adaptive (-not $ungroundedUiSurface.requiresWorkspace -and -not $ungroundedUiSurface.requiresDesign) 'UI discovery retained governed ceremony.'
Assert-Adaptive ((@(Get-AdaptiveIds $ungroundedUiSurface.stages) -join ',') -eq 'research,reclassify') 'UI discovery emitted implementation stages before grounding paths.'
Assert-Adaptive ($ungroundedUiSurface.stages[0].command -match 'ui-trace') 'UI discovery did not start with runtime-owner tracing.'

$ungroundedDashboardFeature = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Add a dashboard nutrition trend using real daily calorie and macro totals.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($ungroundedDashboardFeature.profile -eq 'scope-discovery') 'Ungrounded cross-layer feature intent was classified before existing-flow research.'
Assert-Adaptive (-not $ungroundedDashboardFeature.requiresWorkspace -and -not $ungroundedDashboardFeature.requiresDesign) 'Scope discovery created feature or critical ceremony before grounding paths.'
Assert-Adaptive ((@(Get-AdaptiveIds $ungroundedDashboardFeature.stages) -join ',') -eq 'scope-research,reclassify') 'Scope discovery emitted implementation stages before reclassification.'
Assert-Adaptive ($ungroundedDashboardFeature.stages[0].command -match 'brief' -and $ungroundedDashboardFeature.stages[0].command -match 'research') 'Scope discovery omitted compact brief or existing-flow research.'

$dashboardFeaturePaths = @(
    'FoodDiary.Application/Dashboard/Models/DailyCaloriesModel.cs'
    'FoodDiary.Application/Dashboard/Services/DashboardStatisticsMapper.cs'
    'FoodDiary.Presentation.Api/Features/Dashboard/Responses/DailyCaloriesHttpResponse.cs'
    'FoodDiary.Web.Client/src/app/features/dashboard/models/dashboard.data.ts'
    'FoodDiary.Web.Client/src/app/features/dashboard/pages/dashboard.ts'
)
$groundedDashboardFeature = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Extend the existing dashboard response and UI with a nutrition trend using existing daily calorie and macro totals.' `
    -ProposedPath $dashboardFeaturePaths `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($groundedDashboardFeature.profile -eq 'feature') 'Grounded existing dashboard contract extension remained critical.'
Assert-Adaptive ($groundedDashboardFeature.workflowLevel -eq 'standard') 'Bounded feature work did not expose the standard workflow level.'
Assert-Adaptive (-not $groundedDashboardFeature.requiresWorkspace) 'Bounded single-module dashboard feature retained governed evidence workspace ceremony.'
Assert-Adaptive ($groundedDashboardFeature.requiresDesign) 'Grounded dashboard feature lost its normal feature design checkpoint.'

$dashboardLocalDayBugPaths = @(
    'FoodDiary.Application/Dashboard/Queries/GetDashboardSnapshot/GetDashboardSnapshotQuery.cs'
    'FoodDiary.Application/Dashboard/Services/DashboardSectionDataLoader.cs'
    'FoodDiary.Presentation.Api/Features/Dashboard/Requests/GetDashboardSnapshotHttpQuery.cs'
    'FoodDiary.Web.Client/src/app/features/dashboard/api/dashboard.service.ts'
    'FoodDiary.Web.Client/src/app/shell/sidebar/sidebar.facade.ts'
)
$dashboardLocalDayBug = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix dashboard meal aggregation using the local calendar day by adding an optional backward-compatible query parameter to the existing dashboard flow.' `
    -ProposedPath $dashboardLocalDayBugPaths `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($dashboardLocalDayBug.profile -eq 'bug') 'Bounded cross-layer Dashboard fix was elevated to feature.'
Assert-Adaptive (-not $dashboardLocalDayBug.requiresDesign -and -not $dashboardLocalDayBug.requiresWorkspace) 'Bounded cross-layer bug retained design or workspace ceremony.'
Assert-Adaptive ((@(Get-AdaptiveIds @($dashboardLocalDayBug.stages | Where-Object required)) -join ',') -eq 'bug-brief,implementation,focused-verification,completion') 'Bounded cross-layer bug did not receive the four-stage compact route.'
Assert-Adaptive (@($dashboardLocalDayBug.stages | Where-Object { $_.id -eq 'bug-brief' -and $_.command -match 'Compact' -and $_.command -match 'trace' }).Count -eq 1) 'Bounded cross-layer bug omitted compact root-cause tracing.'
Assert-Adaptive (@(Get-AdaptiveIds $dashboardLocalDayBug.stages) -notcontains 'journey-impact' -and @(Get-AdaptiveIds $dashboardLocalDayBug.stages) -notcontains 'design') 'Bounded cross-layer bug retained mandatory journey or design stages.'
Assert-Adaptive (@($dashboardLocalDayBug.stages | Where-Object { $_.id -eq 'completion' -and $_.command -match 'verify-fast' }).Count -eq 1) 'Bounded cross-layer bug did not finish with the fast local gate.'
Assert-Adaptive (@($dashboardLocalDayBug.stages | Where-Object { $_.id -eq 'bug-brief' -and $_.completionEvidence -match 'reproduction' -and $_.completionEvidence -match 'minimal experiment' }).Count -eq 1) 'Bug discovery omitted observable diagnosis before implementation.'
Assert-Adaptive (@($dashboardLocalDayBug.stages | Where-Object { $_.id -eq 'implementation' -and $_.purpose -match 'before changing' -and $_.completionEvidence -match 'RegressionPhase before/after' }).Count -eq 1) 'Bug implementation omitted the same-test red/green evidence without adding stages.'

$localReactiveBug = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix an Angular effect that accidentally tracks signal reads inside clearState and reopens the existing result.' `
    -ProposedPath @(
        'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-input-bar.ts',
        'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-input-bar.spec.ts'
    ) `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($localReactiveBug.profile -eq 'bug') 'Local reactive bug was not classified as a bounded bug.'
Assert-Adaptive (@($localReactiveBug.stages | Where-Object { $_.id -eq 'completion' -and $_.command -match 'verify-fast' }).Count -eq 1) 'Local reactive bug did not finish with the fast local gate.'
Assert-Adaptive (@($localReactiveBug.stages.command | Where-Object { $_ -match 'wiki\.ps1 verify$' }).Count -eq 0) 'Local reactive bug retained a mandatory local full Wiki verify.'

$migrationFeature = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Add a database migration to persist daily nutrition trend snapshots.' `
    -ProposedPath 'FoodDiary.Infrastructure/Persistence/Migrations/AddNutritionTrendSnapshots.cs' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($migrationFeature.profile -eq 'critical' -and $migrationFeature.requiresWorkspace) 'Explicit persistence migration was weakened by scope discovery.'

$criticalCoverageOnly = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Add coverage for OpenTelemetry, email outbox, and provider failure behavior without changing production code.' `
    -ProposedPath @(
        'Hosts/tests/FoodDiary.Web.Api.Tests/Extensions/OpenTelemetryConfigurationTests.cs',
        'Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/EmailOutboxTests.cs',
        'Platform/tests/FoodDiary.Infrastructure.Tests/Services/AiPromptProviderTests.cs'
    ) `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($criticalCoverageOnly.profile -eq 'test-only') 'Test-only coverage inherited critical risk from unchanged production code.'
Assert-Adaptive ($criticalCoverageOnly.workflowLevel -eq 'small') 'Test-only work did not expose the small workflow level.'
Assert-Adaptive (-not $criticalCoverageOnly.requiresDecisionCheckpoint -and -not $criticalCoverageOnly.requiresDesign -and -not $criticalCoverageOnly.requiresWorkspace) 'Test-only coverage retained governed ceremony.'
Assert-Adaptive ((@(Get-AdaptiveIds @($criticalCoverageOnly.stages | Where-Object required)) -join ',') -eq 'coverage-brief,test-implementation,focused-verification,completion') 'Test-only coverage did not use the four-stage focused route.'
Assert-Adaptive (@($criticalCoverageOnly.stages.command | Where-Object { $_ -match 'journeys|design|privacy|rollout|wiki\.ps1 verify$' }).Count -eq 0) 'Test-only coverage retained unrelated product or critical workflow commands.'

$testOnlyWithWikiBookkeeping = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Add billing and statistics coverage without changing production code.' `
    -ProposedPath @(
        'tests/FoodDiary.Application.Tests/Statistics/StatisticsTests.cs',
        'Platform/tests/FoodDiary.Infrastructure.Tests/Billing/BillingTests.cs',
        '.llm-wiki/generated/quality-index.json',
        '.llm-wiki/reviews/source-impact-reviews.json'
    ) `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($testOnlyWithWikiBookkeeping.profile -eq 'test-only') 'Derived Wiki bookkeeping prevented test-only routing.'
Assert-Adaptive (-not $testOnlyWithWikiBookkeeping.requiresWorkspace) 'Test-only work with derived Wiki files retained a governed workspace.'

$testInfrastructureChange = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Update the infrastructure test project dependencies.' `
    -ProposedPath 'Platform/tests/FoodDiary.Infrastructure.Tests/FoodDiary.Infrastructure.Tests.csproj' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($testInfrastructureChange.profile -ne 'test-only') 'A test project dependency change was incorrectly treated as test-source-only work.'

$patternExtension = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Port the existing weight-goal pattern to waist goals by following the same repository precedent.' `
    -ProposedPath @(
        'FoodDiary.Domain/Features/WaistGoals/WaistGoal.cs',
        'FoodDiary.Presentation.Api/Features/WaistGoals/WaistGoalsController.cs'
    ) `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($patternExtension.profile -eq 'pattern-extension') 'Grounded extension of an existing repository pattern was routed as design-from-scratch work.'
Assert-Adaptive (-not $patternExtension.requiresDesign -and -not $patternExtension.requiresWorkspace) 'Pattern extension retained governed design ceremony.'
Assert-Adaptive ((@(Get-AdaptiveIds @($patternExtension.stages | Where-Object required)) -join ',') -eq 'precedent-brief,compatibility-delta,implementation,focused-verification,completion') 'Pattern extension did not retain the precedent-focused five-stage route.'

& (Join-Path $PSScriptRoot 'Test-LlmWikiProductJourney.ps1')
$replanJourney = & (Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1') `
    -Query 'Preserve acceptance evidence during delivery replan.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (@(Get-AdaptiveIds $replanJourney.journeys) -notcontains 'FD-BILLING') 'Journey matching treated replan as the billing alias plan.'

$journeyExamples = [ordered]@{
    'отменить подписку' = 'FD-BILLING'
    'оплата Paddle' = 'FD-BILLING'
    'регистрация пользователя' = 'FD-AUTH'
    'распознавание еды по фото' = 'FD-AI-PHOTO'
    'удалить приём пищи' = 'FD-MEAL'
    'изменить ПРИЕМ ПИЩИ' = 'FD-MEAL'
    'приглашение диетолога' = 'FD-DIET'
    'изменить рецепт' = 'FD-CATALOG'
    'отправить письмо' = 'FD-MAIL'
    'привязать телеграм' = 'FD-TELEGRAM'
    'meal plan' = 'FD-MEAL'
    'paid plan' = 'FD-BILLING'
}
foreach ($example in $journeyExamples.GetEnumerator()) {
    $selection = & (Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1') -Query $example.Key -Format Json | ConvertFrom-Json
    $ids = @(Get-AdaptiveIds $selection.journeys)
    Assert-Adaptive ($ids.Count -eq 1 -and $ids[0] -eq $example.Value) "Unexpected product journey for '$($example.Key)': $ids."
    if ($example.Key -eq 'meal plan' -and $ids.Count -eq 1) {
        Assert-Adaptive ($selection.journeys[0].score -eq 20 -and $selection.journeys[0].matchedAliases.Count -eq 1) 'The meal alias received duplicate credit.'
    }
}

$critical = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix Google authentication token linking for an existing account.' `
    -ProposedPath 'FoodDiary.Presentation.Api/Features/Auth/AuthSessionController.cs' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($critical.profile -eq 'critical') 'Authentication and credential work was not routed as critical.'
Assert-Adaptive ($critical.requiresDecisionCheckpoint -and $critical.requiresWorkspace) 'Critical work omitted checkpoint or governed workspace.'
Assert-Adaptive (@(Get-AdaptiveIds $critical.stages) -contains 'independent-review') 'Critical work omitted independent review.'
Assert-Adaptive (@(Get-AdaptiveIds $critical.stages) -contains 'requirements') 'Critical work omitted requirement quality assessment.'
Assert-Adaptive (@(Get-AdaptiveIds $critical.stages) -contains 'delivery-validation') 'Critical work omitted evidence-backed delivery validation.'
Assert-Adaptive (@($critical.stages | Where-Object { $_.id -eq 'independent-review' -and $_.command -match 'delivery-critique' }).Count -eq 1) 'Critical work did not route through adverse delivery critique.'

$journeys = & (Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1') `
    -Query 'Fix the dietologist invitation email link' `
    -ChangedPath 'FoodDiary.Application/Dietologist/Services/DietologistEmailSender.cs' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (@(Get-AdaptiveIds $journeys.journeys) -contains 'FD-DIET') 'Journey impact omitted dietologist collaboration.'
Assert-Adaptive (@(Get-AdaptiveIds $journeys.journeys) -contains 'FD-MAIL') 'Journey impact omitted transactional email.'
Assert-Adaptive (@(Get-AdaptiveIds $journeys.journeys) -notcontains 'FD-MEAL') 'Journey impact produced a broad meal-tracking false positive.'

$billingWebhookJourney = & (Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1') `
    -Query 'Investigate webhook idempotency after a duplicate payment.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (@(Get-AdaptiveIds $billingWebhookJourney.journeys) -contains 'FD-BILLING') 'Webhook idempotency intent did not route to the billing journey.'
Assert-Adaptive (@($billingWebhookJourney.journeys | Where-Object {
    $_.id -eq 'FD-BILLING' -and @($_.evidenceHints | Where-Object { $_ -match 'EfBillingTransactionRunner' }).Count -gt 0
}).Count -eq 1) 'Billing webhook journey omitted transaction-runner evidence guidance.'

$ungrounded = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Fix quasar zephyr nimbus anomaly.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (-not $ungrounded.scopeKnown -and $ungrounded.requiresPathDiscovery) 'Ungrounded intent silently absorbed working-tree paths.'
Assert-Adaptive ($ungrounded.confidence -eq 'low') 'Ungrounded intent did not expose low confidence.'

$repositoryAssessment = & (Join-Path $PSScriptRoot 'Get-LlmWikiAdaptiveWorkflow.ps1') `
    -Objective 'Независимый аудит всего проекта на уязвимости и проблемы.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($repositoryAssessment.profile -eq 'repository-assessment') 'Repository-wide audit was routed as an ungrounded feature.'
Assert-Adaptive ($repositoryAssessment.scopeKnown -and -not $repositoryAssessment.requiresPathDiscovery) 'Repository-wide assessment incorrectly required a feature path.'
Assert-Adaptive (-not $repositoryAssessment.requiresWorkspace -and -not $repositoryAssessment.requiresDesign) 'Read-only repository assessment gained implementation ceremony.'
Assert-Adaptive ((@(Get-AdaptiveIds @($repositoryAssessment.stages | Where-Object required)) -join ',') -eq 'assessment-map,risk-lanes,journey-sampling,verification-sampling,source-validation,assessment-report') 'Repository assessment omitted a required evidence lane.'

$assessmentJourneys = & (Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1') `
    -Query 'Аудит всего проекта на уязвимости и проблемы.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($assessmentJourneys.selectionMode -eq 'repository-assessment-sample') 'Repository assessment did not activate representative journey sampling.'
Assert-Adaptive (@($assessmentJourneys.journeys | Where-Object risk -eq 'critical').Count -ge 5) 'Repository assessment omitted critical product journeys.'

$assessmentIntent = 'Repository-wide audit correctness reliability concurrency architecture privacy security CI operations project.'
$assessmentBrief = & (Join-Path $PSScriptRoot 'Get-LlmWikiTaskBrief.ps1') `
    -Intent $assessmentIntent -SkipQueryCache -Limit 20 -Format Json | ConvertFrom-Json
Assert-Adaptive ($assessmentBrief.analysis.mode -eq 'broad-assessment' -and $assessmentBrief.risk.level -eq 'high' -and $assessmentBrief.risk.score -ge 7) 'Broad assessment brief collapsed to an empty low-risk change brief.'
Assert-Adaptive (@($assessmentBrief.change.scopes).Count -ge 8 -and @($assessmentBrief.change.assessmentModules).Count -ge 30 -and @($assessmentBrief.focusedTests).Count -ge 12) 'Broad assessment brief omitted assessment lanes, modules, or representative tests.'
$assessmentTestPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiTestPlan.ps1') `
    -Intent $assessmentIntent -Limit 30 -Format Json | ConvertFrom-Json
Assert-Adaptive ($assessmentTestPlan.selectionMode -eq 'repository-assessment' -and @($assessmentTestPlan.focusedTestFiles).Count -ge 16) 'Repository assessment test plan omitted representative risk-lane tests.'
Assert-Adaptive (@($assessmentTestPlan.scenarios.id) -contains 'assessment-webhook-authenticity' -and @($assessmentTestPlan.scenarios.id) -contains 'assessment-migration-safety') 'Repository assessment omitted webhook or migration scenarios.'
Assert-Adaptive (@($assessmentTestPlan.commands.id) -contains 'assessment-dependencies' -and $null -ne $assessmentTestPlan.prerequisites) 'Repository assessment omitted dependency inventory or cold-checkout prerequisites.'
$assessmentResearch = & (Join-Path $PSScriptRoot 'Get-LlmWikiResearchPacket.ps1') `
    -Objective $assessmentIntent -Purpose Assessment -Limit 10 -Format Json | ConvertFrom-Json
Assert-Adaptive ($assessmentResearch.workflow.profile -eq 'repository-assessment' -and $assessmentResearch.readiness.assessmentComplete) 'Repository assessment research incorrectly required a feature edit boundary.'
Assert-Adaptive ($assessmentResearch.diagnostics.historyDeferred -and @($assessmentResearch.openQuestions | Where-Object blocking).Count -eq 0) 'Repository assessment research did not use its bounded fast path or invented a feature-scope question.'
Assert-Adaptive (-not $assessmentResearch.readiness.readyToImplement -and $assessmentResearch.readiness.implementationStatus -eq 'not-applicable') 'Read-only repository assessment was mislabeled as implementation-ready.'
}
if ($Group -in @('All', 'Experience')) {
$workspaceReuseName = ".workspace-reuse-$([Guid]::NewGuid().ToString('N'))"
$workspaceReusePath = "$smokeSandboxRelative/$workspaceReuseName"
$workspaceReuseAbsolute = Join-Path $repositoryRoot $workspaceReusePath
try {
    New-Item -ItemType Directory -Path $workspaceReuseAbsolute -Force | Out-Null
    [IO.File]::WriteAllText(
        (Join-Path $workspaceReuseAbsolute 'workspace.json'),
        (([pscustomobject]@{ objective = 'Original Dietologist objective' } | ConvertTo-Json) + [Environment]::NewLine),
        [Text.UTF8Encoding]::new($false))
    $reuseError = ''
    try {
        & (Join-Path $PSScriptRoot 'Start-LlmWikiDevelopment.ps1') -Objective 'New Notifications objective' -WorkspacePath $workspaceReusePath | Out-Null
    } catch { $reuseError = $_.Exception.Message }
    Assert-Adaptive ($reuseError -match 'belongs to a different objective') 'Start silently reused a governed workspace from another objective.'
} finally {
    Remove-Item -LiteralPath $workspaceReuseAbsolute -Recurse -Force -ErrorAction SilentlyContinue
}
$precedents = & (Join-Path $PSScriptRoot 'Get-LlmWikiGitPrecedents.ps1') `
    -Objective 'Improve photo annotation visibility' `
    -ScopePath 'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result' `
    -Limit 5 `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($precedents.searchedCommitCount -gt 0) 'Precedent search inspected no Git history.'
# Note: this checks for scope-matched precedent evidence rather than a specific commit subject,
# because Get-LlmWikiGitPrecedents.ps1 bounds its search to the most recent 300 commits and any
# commit pinned by subject text alone will eventually age out of that window as the repo grows.
Assert-Adaptive (@($precedents.precedents | Where-Object { @($_.matchedPaths).Count -gt 0 }).Count -gt 0) 'Precedent search omitted a scope-matched precedent.'

$research = & (Join-Path $PSScriptRoot 'Get-LlmWikiResearchPacket.ps1') `
    -Objective 'Improve photo annotation visibility' `
    -ProposedPath 'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-photo-result' `
    -Limit 5 `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (@($research.discovery.groundedPaths).Count -gt 0) 'Research did not ground the task in current repository paths.'
Assert-Adaptive (@($research.precedents).Count -gt 0) 'Research omitted Git precedents.'
Assert-Adaptive (@($research.authority).Count -ge 2) 'Research omitted authority and provenance guidance.'
# Note: Get-LlmWikiResearchPacket.ps1 drops any lane with zero evidence and zero sources (see its
# `Where-Object { evidenceCount -gt 0 -or sources.Count -gt 0 }` filter). The 'integrations' lane is
# backend-flavored (HttpClients/HostedServices/Webhooks/DI); a frontend-only proposed path such as this
# one legitimately has no integrations evidence, so asserting that lane's presence here is unsound.
Assert-Adaptive (@($research.researchLanes).Count -gt 0) 'Research packet omitted its evidence lanes.'

$solutions = & (Join-Path $PSScriptRoot 'Get-LlmWikiSolutionComparison.ps1') `
    -Objective 'Improve the Wiki developer experience.' `
    -Option 'Extend the existing adaptive flow.','Replace it with a second workflow.' `
    -ProposedPath '.llm-wiki/tools/Get-LlmWikiAdaptiveWorkflow.ps1' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($solutions.alternatives.Count -eq 2 -and $solutions.recommendedOptionId -eq 'OPT-01') 'Solution comparison did not prefer the bounded existing-flow option.'
Assert-Adaptive ($solutions.schemaVersion -eq 2) 'Solution comparison did not expose the evidence-backed schema.'
Assert-Adaptive ($solutions.alternatives[0].evidenceCoverage.groundedPathCount -gt 0) 'Solution comparison omitted grounded current-source evidence.'
Assert-Adaptive (@($solutions.alternatives[1].rejectionConditions).Count -gt 0 -and -not [string]::IsNullOrWhiteSpace($solutions.alternatives[1].decisionChangesWhen)) 'Solution comparison omitted rejection or decision-change criteria.'
Assert-Adaptive ($solutions.alternatives[1].recommendation -eq 'requires-boundary-evidence' -and $solutions.alternatives[1].evidenceCoverage.status -ne 'grounded') 'Structural alternative was treated as grounded without boundary evidence.'

$groundedStructuralSolutions = & (Join-Path $PSScriptRoot 'Get-LlmWikiSolutionComparison.ps1') `
    -Objective 'Replace a boundary that cannot preserve the required invariant.' `
    -Option 'Extend the existing boundary.','Introduce a separate subsystem.' `
    -ProposedPath '.llm-wiki/tools/Get-LlmWikiSolutionComparison.ps1' `
    -BoundaryEvidence '.llm-wiki/tools/Get-LlmWikiSolutionComparison.ps1: the current option model cannot represent the required boundary invariant.' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($groundedStructuralSolutions.alternatives[1].evidenceCoverage.status -eq 'grounded') 'Explicit structural boundary evidence did not close the evidence gap.'
Assert-Adaptive (@($groundedStructuralSolutions.alternatives[1].evidence | Where-Object kind -eq 'boundary-evidence').Count -eq 1) 'Structural comparison omitted caller-supplied boundary evidence.'

$architecturalDesign = & (Join-Path $PSScriptRoot 'Get-LlmWikiDesignCheckpoint.ps1') `
    -Objective 'Introduce a durable architecture boundary for Wiki planning.' `
    -ProposedPath '.llm-wiki/tools/Get-LlmWikiImplementationPlan.ps1' `
    -Decision 'Preserve existing phase contracts and add acceptance-oriented slices as an additive output.' `
    -Criterion 'The existing phase contract remains available.' `
    -BehaviorSpec @{
        currentBehavior = 'Wiki planning emits the current phase contracts.'
        preservedBehavior = @('Existing phase IDs remain compatible.')
        nonGoals = @('Replace the existing workflow.')
        examples = @(
            @{ kind = 'success'; given = 'A grounded phase'; when = 'Request its plan'; then = 'The existing phase ID is retained.' }
            @{ kind = 'boundary'; given = 'A bounded bug'; when = 'Request its design'; then = 'No vertical-slice ceremony is required.' }
        )
    } `
    -Limit 4 `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($architecturalDesign.sliceStrategy.enabled -and $architecturalDesign.sliceStrategy.kind -eq 'vertical-outcome') 'Architectural design did not enable vertical outcome slices.'
Assert-Adaptive (-not $architecturalDesign.ready -and $architecturalDesign.behaviorSpecification.status -eq 'specified' -and $architecturalDesign.planReview.status -eq 'needs-review') 'Design became ready before reviewing whether the plan satisfies its outcomes.'
Assert-Adaptive (@($architecturalDesign.decisionQuestions | Where-Object { $_.status -eq 'resolved' -and -not $_.blocking }).Count -gt 0) 'Resolved design input remained presented as an open decision.'
Assert-Adaptive (@($architecturalDesign.designSlices).Count -eq 3) 'Architectural design did not produce the bounded three-slice decomposition.'
Assert-Adaptive (@(Get-AdaptiveIds $architecturalDesign.designSlices) -contains 'slice-minimum-behavior') 'Vertical decomposition omitted the minimum observable behavior slice.'
$planReviewFixture = @{
    planFingerprint = $architecturalDesign.planReview.planFingerprint
    outcomes = @($architecturalDesign.planReview.acceptanceCriteria | ForEach-Object { @{ criterion = $_; phaseIds = @($architecturalDesign.implementationPhases.id); verification = 'Run the existing phase-contract and design-output regressions.'; reasoning = 'Test fixture: retain current phases and validate additive slice output.' } })
    perspectives = @($architecturalDesign.planReview.perspectives | ForEach-Object { @{ id = $_.id; status = 'covered'; reasoning = 'Test fixture: current planner and design consumers keep the same phase IDs; focused tests cover bounded bugs and the additive design output.' } })
    findings = @()
}
$reviewedDesign = & (Join-Path $PSScriptRoot 'Get-LlmWikiDesignCheckpoint.ps1') `
    -Objective $architecturalDesign.objective `
    -ProposedPath '.llm-wiki/tools/Get-LlmWikiImplementationPlan.ps1' `
    -Decision 'Preserve existing phase contracts and add acceptance-oriented slices as an additive output.' `
    -Criterion @($architecturalDesign.planReview.acceptanceCriteria) `
    -BehaviorSpec $architecturalDesign.behaviorSpecification `
    -ReviewContent $planReviewFixture `
    -Limit 4 -Format Json | ConvertFrom-Json
Assert-Adaptive ($reviewedDesign.ready -and $reviewedDesign.planReview.status -eq 'reviewed') 'A complete current plan review did not make the grounded design ready.'

$bugDesign = & (Join-Path $PSScriptRoot 'Get-LlmWikiDesignCheckpoint.ps1') `
    -Objective 'Fix a local Wiki output formatting bug.' `
    -ProposedPath '.llm-wiki/tools/Get-LlmWikiSolutionComparison.ps1' `
    -Limit 4 `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (-not $bugDesign.sliceStrategy.enabled -and @($bugDesign.designSlices).Count -eq 0) 'Bounded bug design gained vertical-slice ceremony.'
Assert-Adaptive ($bugDesign.behaviorSpecification.status -eq 'not-required') 'Ordinary bug work gained a mandatory behavior specification.'

$qa = & (Join-Path $PSScriptRoot 'Get-LlmWikiManualQaPlan.ps1') `
    -Objective 'Fix the dietologist invitation email link.' `
    -ProposedPath 'FoodDiary.Application/Dietologist/Services/DietologistEmailSender.cs' `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (@($qa.journeys) -contains 'FD-DIET') 'Manual QA plan omitted the matched product journey.'
Assert-Adaptive (@(Get-AdaptiveIds $qa.cases) -contains 'QA-ERROR') 'Manual QA plan omitted generic negative coverage.'
Assert-Adaptive (@(Get-AdaptiveIds $qa.cases) -notcontains 'QA-MOBILE') 'Backend-only manual QA plan retained irrelevant frontend ceremony.'

$experience = & (Join-Path $PSScriptRoot 'Get-LlmWikiExperience.ps1') `
    -Action next `
    -WorkspacePath "$smokeSandboxRelative/adaptive-experience-$([Guid]::NewGuid().ToString('N'))" `
    -Objective 'Improve photo annotation visibility with clearer SVG connectors.' `
    -ProposedPath $visualPaths `
    -Format Json | ConvertFrom-Json
Assert-Adaptive (-not [string]::IsNullOrWhiteSpace([string]$experience.nextAction)) 'Compact experience did not return one next action.'
Assert-Adaptive ($experience.ceremonyBudget.label -eq 'visual-focused') 'Compact experience omitted the routed ceremony budget.'
$idleExperience = & (Join-Path $PSScriptRoot 'Get-LlmWikiExperience.ps1') `
    -WorkspacePath "$smokeSandboxRelative/no-active-workspace-$([Guid]::NewGuid().ToString('N'))" `
    -Format Json | ConvertFrom-Json
Assert-Adaptive ($idleExperience.state -eq 'idle' -and $idleExperience.mode -eq 'no-active-workspace') 'Compact experience did not return a useful idle status without a governed workspace.'

$outcomeRoot = Join-Path (Get-LlmWikiSmokeSandboxRoot -RepositoryRoot $repositoryRoot) "workspace-outcomes-$([Guid]::NewGuid().ToString('N'))"
$previousOutcomeRoot = $env:LLM_WIKI_WORKSPACE_OUTCOME_ROOT
try {
    $env:LLM_WIKI_WORKSPACE_OUTCOME_ROOT = $outcomeRoot
    $metrics = & (Join-Path $PSScriptRoot 'Get-LlmWikiWorkflowMetrics.ps1') `
        -TasksPath "$smokeSandboxRelative/no-such-task-root" `
        -Format Json | ConvertFrom-Json
    Assert-Adaptive ($metrics.schemaVersion -eq 4 -and $metrics.workspaceCount -eq 0 -and $metrics.ceremony.adoptionStatus -eq 'insufficient-data' -and $null -ne $metrics.adaptive) 'Workflow metrics did not handle an empty task history or expose adaptive runs.'
    & (Join-Path $PSScriptRoot 'Write-LlmWikiWorkspaceOutcome.ps1') `
        -WorkspacePath '.artifacts/llm-wiki/tasks/completed-example' `
        -RegistryRoot $outcomeRoot `
        -Completion ([pscustomobject]@{ objective = 'Completed example'; finishedAtUtc = [DateTime]::UtcNow.ToString('o'); git = [pscustomobject]@{ head = 'abc' }; readiness = [pscustomobject]@{ score = 100 }; completionFingerprint = ('b' * 64) }) | Out-Null
    $durableMetrics = & (Join-Path $PSScriptRoot 'Get-LlmWikiWorkflowMetrics.ps1') -TasksPath "$smokeSandboxRelative/no-such-task-root" -Format Json | ConvertFrom-Json
    Assert-Adaptive ($durableMetrics.ceremony.adoptionStatus -eq 'observed-from-outcome-ledger' -and $durableMetrics.ceremony.durableOutcomeCount -eq 1) 'Workflow metrics did not retain sealed workspace adoption evidence.'
} finally {
    if ([string]::IsNullOrWhiteSpace($previousOutcomeRoot)) { Remove-Item Env:LLM_WIKI_WORKSPACE_OUTCOME_ROOT -ErrorAction SilentlyContinue } else { $env:LLM_WIKI_WORKSPACE_OUTCOME_ROOT = $previousOutcomeRoot }
    if (Test-Path -LiteralPath $outcomeRoot) { Remove-Item -LiteralPath $outcomeRoot -Recurse -Force }
}

$workspaceName = "adaptive-smoke-$([Guid]::NewGuid().ToString('N'))"
$workspace = ".artifacts/llm-wiki/tasks/$workspaceName"
$absoluteWorkspace = Join-Path $repositoryRoot $workspace
try {
    New-Item -ItemType Directory -Path $absoluteWorkspace -Force | Out-Null
    $descriptor = [pscustomobject]@{ objective = 'Exercise adaptive pause and resume.' }
    [IO.File]::WriteAllText((Join-Path $absoluteWorkspace 'workspace.json'), (($descriptor | ConvertTo-Json) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
    $status = [pscustomobject]@{
        currentPacketFingerprint = ('a' * 64)
        refreshRequired = $false
        blockingReasons = @()
        nextActions = @('Continue focused implementation.')
    }
    $pause = & (Join-Path $PSScriptRoot 'Manage-LlmWikiAdaptiveSession.ps1') pause `
        -WorkspacePath $workspace `
        -StatusInput $status `
        -HandoffMarkdown @('# AI Task Handoff', '', 'Synthetic bounded smoke handoff.') `
        -Format Json | ConvertFrom-Json
    Assert-Adaptive ($pause.valid -and $pause.session.state -eq 'paused') 'Pause did not create a valid continuity receipt.'
    Assert-Adaptive (Test-Path -LiteralPath (Join-Path $absoluteWorkspace 'adaptive-handoff.md') -PathType Leaf) 'Pause omitted its handoff file.'
    $resume = & (Join-Path $PSScriptRoot 'Manage-LlmWikiAdaptiveSession.ps1') resume `
        -WorkspacePath $workspace `
        -StatusInput $status `
        -DoctorInput ([pscustomobject]@{ valid = $true }) `
        -Format Json | ConvertFrom-Json
    Assert-Adaptive ($resume.valid -and $resume.canContinueWithoutRefresh) 'Resume rejected unchanged valid continuity.'
    Assert-Adaptive (-not $resume.continuity.headChanged -and -not $resume.continuity.packetDrift) 'Resume reported false drift.'
} finally {
    if (Test-Path -LiteralPath $absoluteWorkspace) { Remove-Item -LiteralPath $absoluteWorkspace -Recurse -Force }
}

$deliveryWorkspaceName = "delivery-smoke-$([Guid]::NewGuid().ToString('N'))"
$deliveryWorkspace = ".artifacts/llm-wiki/tasks/$deliveryWorkspaceName"
$deliveryAbsolute = Join-Path $repositoryRoot $deliveryWorkspace
try {
    New-Item -ItemType Directory -Path $deliveryAbsolute -Force | Out-Null
    $deliveryFixture = [pscustomobject]@{
        valid = $false
        gates = @(
            [pscustomobject]@{ id = 'requirements'; passed = $true; summary = '1 criterion, 0 blocking findings' }
            [pscustomobject]@{ id = 'acceptance'; passed = $false; summary = '0/1 satisfied' }
            [pscustomobject]@{ id = 'proof-of-change'; passed = $false; summary = 'not yet applicable' }
        )
        requirementCoverage = @([pscustomobject]@{ id = 'AC-001'; text = 'The invitation email opens the authenticated invitation page.'; status = 'pending'; mapped = $false; mappingCount = 0; evidenceNote = ''; proven = $false })
        journeyImpact = @([pscustomobject]@{ id = 'FD-DIET'; risk = 'critical'; title = 'Dietologist invitation and collaboration' })
        nextActions = @('Map and prove acceptance criterion AC-001.')
    }
    $delivery = & (Join-Path $PSScriptRoot 'Invoke-LlmWikiDeliveryWorkflow.ps1') status `
        -WorkspacePath $deliveryWorkspace `
        -AssessmentInput $deliveryFixture `
        -Format Json | ConvertFrom-Json
    Assert-Adaptive (@(Get-AdaptiveIds $delivery.assessment.gates) -contains 'requirements') 'Delivery status omitted the requirement gate.'
    Assert-Adaptive (@(Get-AdaptiveIds $delivery.assessment.gates) -contains 'proof-of-change') 'Delivery status omitted proof-of-change.'
    Assert-Adaptive (@(Get-AdaptiveIds $delivery.assessment.journeyImpact) -contains 'FD-DIET') 'Delivery status omitted journey impact.'
    Assert-Adaptive (-not $delivery.valid) 'Unresolved acceptance evidence was incorrectly approved.'
    $replan = & (Join-Path $PSScriptRoot 'Invoke-LlmWikiDeliveryWorkflow.ps1') replan `
        -WorkspacePath $deliveryWorkspace `
        -Reason 'Synthetic dry-run validates controlled replanning.' `
        -DryRun `
        -AssessmentInput $deliveryFixture `
        -RefreshPreviewInput ([pscustomobject]@{ invalidation = [pscustomobject]@{ invalidatedChecks = @(); invalidatedReviews = @(); invalidatedCriteria = @() } }) `
        -Format Json | ConvertFrom-Json
    Assert-Adaptive (-not $replan.applied) 'Dry-run replanning mutated the workspace.'
    Assert-Adaptive ($replan.note -match 'does not widen') 'Replanning omitted its scope-boundary invariant.'
} finally {
    if (Test-Path -LiteralPath $deliveryAbsolute) { Remove-Item -LiteralPath $deliveryAbsolute -Recurse -Force }
}
}

if ($failures.Count -gt 0) {
    Write-Host "Adaptive workflow smoke failed with $($failures.Count) error(s):"
    foreach ($failure in $failures) { Write-Host " - $failure" }
    exit 1
}
Write-Host "Adaptive workflow smoke passed ($Group): routing, ceremony budgets, compact next action, solutions, QA journeys, delivery gates, controlled replanning, research, precedents, and pause/resume continuity."
