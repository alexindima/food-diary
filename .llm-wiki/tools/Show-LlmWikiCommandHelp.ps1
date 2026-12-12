[CmdletBinding()]
param(
    [Parameter(Mandatory)][string[]]$Command,
    [ValidateSet('Text', 'Json', 'Object')][string]$Format = 'Text'
)

$ErrorActionPreference = 'Stop'
$wikiRoot = Split-Path -Parent $PSScriptRoot
$registry = Get-Content -LiteralPath (Join-Path $wikiRoot 'policies/command-registry.json') -Raw | ConvertFrom-Json
$tiers = @{}
foreach ($tier in $registry.tiers) {
    foreach ($name in $tier.commands) { $tiers[$name] = $tier.id }
}
$families = @{}
foreach ($group in ($registry.tiers | Where-Object id -eq 'experimental').families.PSObject.Properties) {
    foreach ($family in $group.Value.PSObject.Properties) {
        if ($families.ContainsKey($family.Name)) { throw "Duplicate experimental family: $($family.Name)" }
        $families[$family.Name] = @{ group = $group.Name; purpose = $family.Value }
    }
}

# Read the dispatcher without executing it. Several actions share a route, so
# these are inputs read by the route, not a claim that every input is required.
$ast = (Get-Command -Name (Join-Path $wikiRoot 'wiki.ps1') -CommandType ExternalScript).ScriptBlock.Ast
$router = $ast.Find({
    param($node)
    $node -is [Management.Automation.Language.SwitchStatementAst] -and $node.Condition.Extent.Text -eq '$Command'
}, $true)
$routes = @{ help = $router.Default }
foreach ($clause in $router.Clauses) {
    if ($Command.Count -eq 1 -and -not $clause.Item1.Extent.Text.Contains("'$($Command[0])'", [StringComparison]::OrdinalIgnoreCase)) { continue }
    foreach ($name in $clause.Item1.FindAll({
        param($node)
        $node -is [Management.Automation.Language.StringConstantExpressionAst]
    }, $true)) { $routes[$name.Value] = $clause.Item2 }
}
$parameters = @{}
foreach ($parameter in $ast.ParamBlock.Parameters) {
    $name = $parameter.Name.VariablePath.UserPath
    if ($name -eq 'Command') { continue }
    $type = ($parameter.Attributes | Where-Object { $_ -is [Management.Automation.Language.TypeConstraintAst] }).TypeName.Name
    $displayName = switch ($name) { Objective { 'Intent' } ProposedPath { 'PlannedPath' } default { $name } }
    $parameters[$name] = if ($type -eq 'switch') { "-$displayName" } else { "-$displayName <$type>" }
}

$help = @{
    help = @('help [-Tier core|governed|experimental] [-Detailed] [-Format Text|Json]', 'List examples by tier. Detailed includes compatibility routes. Append -Help to any command to inspect it without running it.')
    develop = @("develop -Intent '<task>' [-PlannedPath <path[]>] [-ChangedPath <path[]>] [-BaseRef <revision> -HeadRef <revision>] [-Format Text|Json]", 'Capture a task baseline and choose the workflow for a bounded change. Plan with confirmed repository paths. Use start with an explicit workspace for large cross-layer changes.')
    journeys = @("journeys -Query '<user action>' [-ChangedPath <path[]>] [-Limit <1..50>] [-Format Text|Json]", 'Find relevant scenarios, review areas and evidence hints by question or file. Confirm the suggested path in source.')
    next = @("next [-Intent '<task>'] [-PlannedPath <path[]>] [-WorkspacePath <task>] [-Format Text|Json]", 'Show the next action for a task or discover the scope of a new request.')
    status = @('status [-WorkspacePath <task>] [-Format Text|Json]', 'Inspect progress and outstanding work for the active or specified workspace.')
    'context-explain' = @("context-explain -Query '<term>' [-Module <owner>] [-PlannedPath <paths>] [-Limit <1..20>] [-Format Text|Json]", 'Inspect ranking signals for a query using the existing graph. This does not rebuild the graph.')
    'task-cache-find' = @('task-cache-find -WorkspacePath <task> -CheckId <check> [-SourceWorkspacePath <source>] [-Format Text|Json]', 'Find sealed evidence compatible with an unresolved check.')
    'task-cache-reuse' = @('task-cache-reuse -WorkspacePath <task> -CheckId <check> [-SourceWorkspacePath <source>] -DryRun [-Format Text|Json]', 'Preview evidence reuse. Omitting -DryRun imports evidence into the target workspace. Prefer evidence-run for fresh results.')
    'research-next-question' = @("research-next-question -Intent '<task>' [-PlannedPath <paths>] [-Format Text|Json]", 'Identify the next unresolved research question.')
    precedents = @("precedents -Intent '<task>' [-PlannedPath <paths>] [-Format Text|Json]", 'Look up comparable changes in Git history.')
    solutions = @("solutions -Intent '<task>' [-PlannedPath <paths>] [-Format Text|Json]", 'Compare candidate approaches for an intended change.')
    extraction = @('extraction -Module <owner> [-Format Text|Json]', 'Check module extraction readiness.')
    qa = @("qa -Intent '<task>' [-PlannedPath <paths>] [-Format Text|Json]", 'Prepare a manual QA plan for the intended change.')
    'visual-qa' = @("visual-qa -Url '<page>' -FixturePath <fixture> -ResultSelector '<selector>' [-Run] [-Format Text|Json]", 'Prepare a visual QA run. Pass -Run only when ready to operate the specified page.')
    'verify-status' = @('verify-status [-VerifyRunId <run>] [-Format Text|Json]', 'Read the current or specified verification progress report.')
    verify = @('verify [-BaseRef <revision>] [-ChangedPath <paths>] [-MaxConcurrency <count>] [-Detached]', 'Run Wiki verification for the affected scope. Use verify-status to inspect progress.')
    'verify-full' = @('verify-full [-VerificationProfile Focused|Core|Full] [-MaxConcurrency <count>]', 'Run full verification with the selected regression suite. Focused is the default.')
    update = @('update [-AffectedOnly] [-ChangedPath <paths>] [-VerifyAfterUpdate]', 'Regenerate compiled Wiki indexes. Limit the update to affected paths or request a follow-up verification.')
    'api-compat' = @('api-compat [-BaseRef <revision>] [-FailOnBreaking] [-Format Text|Json]', 'Check API compatibility against the selected base.')
    completion = @("completion [-ChangedPath <paths>] [-Reason '<review rationale>']", 'Regenerate affected indexes and verify the change. A supplied rationale records outstanding grouped source reviews.')
    'repair-verify' = @("repair-verify [-BaseRef <revision>] [-ChangedPath <paths>]", 'Run Wiki self-maintenance, regenerate affected indexes and verify after repair.')
    'continue-ui' = @("continue-ui [-Intent '<task>'] [-ChangedPath <paths>] [-Format Text|Json]", 'Inspect accumulated UI changes before continuing a visual iteration.')
    contracts = @("contracts [-Query '<backend contract>'] [-Limit <1..50>] [-Format Text|Json]", 'Find API contracts and backend entry points.')
    debt = @("debt [-QualityArea Product|Wiki|All] [-Query '<term>'] [-Limit <1..50>]", 'Inspect code quality findings for the selected area.')
    decision = @('decision [-ChangedPath <paths>] [-Format Text|Json]', 'Identify architectural decision context for affected paths.')
    dependencies = @('dependencies [-BaseRef <revision>] [-RepositoryWide] [-Format Text|Json]', 'Inspect dependency changes and review obligations.')
    diff = @('diff [-BaseRef <revision> -HeadRef <revision>] [-ChangedPath <paths>] [-Format Text|Json]', 'Map the selected diff to its affected layers and modules.')
    domain = @("domain [-Query '<type or field>'] [-Limit <1..50>] [-Format Text|Json]", 'Search the domain and persistence index.')
    'failure-add' = @('failure-add -Id <id> -Symptom <symptom> -Cause <cause> -Fix <resolution> -PathPattern <paths> -Verification <checks>', 'Record a known failure, its cause, resolution and verification.')
    failures = @("failures [-Query '<symptom>']", 'Look up known failures and their resolutions.')
    'graph-build' = @('graph-build [-BackendOnlyRefresh] [-Format Text|Json]', 'Refresh the local code graph. This writes generated data.')
    'graph-status' = @('graph-status [-Format Text|Json]', 'Inspect the code graph status.')
    'graph-coverage' = @('graph-coverage [-Format Text|Json]', 'Inspect graph coverage before relying on indexed relationships.')
    'graph-impact' = @('graph-impact -ChangedPath <paths> [-Limit <1..50>] [-Format Text|Json]', 'Trace indexed impact from selected paths.')
    handoff = @('handoff -EvidencePath <evidence.json> [-OutputPath <summary>]', 'Summarize evidence for a handoff. Use task-handoff to inspect a workspace.')
    impact = @('impact [-ChangedPath <paths>] [-BaseRef <revision> -HeadRef <revision>] [-FailOnUnreviewed]', 'Find affected Wiki pages and pending source reviews.')
    'impact-simulate' = @("impact-simulate -Intent '<task>' -PlannedPath <paths> [-Format Text|Json]", 'Preview the potential impact of planned changes.')
    lint = @('lint [-Format Text|Json]', 'Check Wiki page contracts and structure.')
    packet = @("packet [-Intent '<task>'] [-ChangedPath <paths>] [-Format Text|Json]", 'Prepare a change packet for the selected scope.')
    policy = @('policy [-ChangedPath <paths>] [-EvidencePath <evidence.json>] [-Detailed] [-Format Text|Json]', 'Check change policy and applicable evidence requirements.')
    readiness = @('readiness [-ChangedPath <paths>] [-EvidencePath <evidence.json>] [-FailOnNotReady] [-Format Text|Json]', 'Assess release readiness for the scoped changes and evidence.')
    report = @('report [-ChangedPath <paths>] [-OutputPath <file>] [-Format Text|Json]', 'Prepare a change review report. An output path writes the report.')
    review = @("review -Id <page> -Reason '<review rationale>'", 'Record a source review after checking the affected page against current code.')
    'review-affected' = @("review-affected -ReviewAreaReason '<area>=<review rationale>' [-ChangedPath <paths>]", 'Record review reasons for affected source areas.')
    rollout = @('rollout [-ChangedPath <paths>] [-Format Text|Json]', 'Identify rollout steps and risks for an affected change.')
    security = @("security [-Query '<term>'] [-Limit <1..50>] [-Format Text|Json]", 'Find security review leads to confirm in source.')
    smoke = @('smoke [-SmokeGroup portable|linux|tools] [-AffectedOnly] [-ChangedPath <paths>]', 'Run the selected smoke tests. Use tools for the Wiki regression catalog.')
    ui = @("ui [-Query '<component>'] [-Limit <1..50>] [-Format Text|Json]", 'Find frontend contracts, components and related evidence.')
    'ui-finalize' = @('ui-finalize [-ChangedPath <paths>] [-BaseRef <revision>]', 'Refresh affected indexes and run strict checks after UI changes.')
    'ui-trace' = @("ui-trace -Query '<component or action>' [-PlannedPath <paths>] [-Format Text|Json]", 'Locate the runtime owner of a frontend interaction.')
    'verify-fast' = @('verify-fast [-ChangedPath <paths>] [-BaseRef <revision>]', 'Run focused development checks with cache reuse.')
    'verify-strict-affected' = @('verify-strict-affected [-ChangedPath <paths>] [-BaseRef <revision>]', 'Run the strict affected gate without verification cache reuse.')
    'workflow-metrics' = @('workflow-metrics [-TasksPath <directory>] [-Format Text|Json]', 'Inspect workflow durations and outcomes for recorded operations.')
    'workspace-policy' = @('workspace-policy [-PolicyPath <file>] [-FailOnInvalid] [-Format Text|Json]', 'Validate task workspace policies.')
    design = @("design -Intent '<outcome>' -PlannedPath <paths> -BehaviorSpec <object> -Criterion <outcomes> [-ReviewContent <object>] [-Format Json]", 'Design-required routes review outcome coverage, consumers, failures, sequence and scope. Bind ReviewContent to planReview.planFingerprint; unresolved or stale reviews keep ready=false.')
    'task-context-show' = @('task-context-show -WorkspacePath <task> [-Role researcher|implementer|reviewer] [-Format Json]', 'Prepares a role assignment from the same validated, redacted bounded bundle. Invalid or stale bundles produce no assignment; this does not launch an agent.')
    evals = @('evals [-Detailed] | evals -Behavioral [-EvaluationPath <paired-run-manifest.json>] [-Format Json]', 'Default evals remain deterministic routing checks. Behavioral mode lists pressure scenarios or validates paired reviewed transcripts; no supplied runs means not-run.')
    'verification-telemetry-archive' = @('verification-telemetry-archive [-Format Json]', 'Preserves the complete active history in an immutable hash-bound archive and starts a new active metrics window. Existing execution evidence is unchanged.')
    context = @("context -Query '<question or exact file>' [-Module <owner>] [-ChangeType Any|Backend|Frontend|Tests] [-Compact] [-Limit <1..50>] [-Format Text|Json]", 'Retrieves fresh ranked sources; compact JSON uses one bounded list with test evidence and a 12000-character budget.')
    start = @("start -Intent '<large task>' [-PlannedPath <path[]>] [-Criterion '<observable outcome>' ...] [-WorkspacePath <path>]", 'Creates research and scoped acceptance criteria; explicit criteria replace generic starter outcomes.')
    'evidence-check' = @("evidence-check -EvidencePath <evidence.json> -Id <required-or-supplemental-id> -Status passed|failed|not-applicable -EvidenceCommand '<actual command>' [-Reason '<evidence>'] [-Format Json]", 'Required definitions stay canonical. Output flags are allowed; --no-build requires a successful build receipt for current sources. Unknown IDs with commands become supplemental results and never satisfy required gates.')
    'evidence-run' = @("evidence-run -EvidencePath <evidence.json> -Id <id> [-EvidenceCommand '<focused test command>' -RegressionPhase before|after -TestPath <test files> -ExpectedFailure '<distinctive assertion message>']", 'Ordinary runs execute canonical required checks. Regression runs use a distinct supplemental ID: before records an expected failing assertion, after runs the same command and unchanged tests. Both logs are retained; a manual pass cannot confirm the pair. ExpectedFailure and TestPath are required before; after can reuse them.')
    'evidence-artifact' = @("evidence-artifact -EvidencePath <evidence.json> -Id <review-id> -OutputPath <existing artifact> [-EvidenceKind screenshot|browser-log|accessibility-report|video]", 'Id identifies a review obligation, not a new artifact or check. Read evidence.json reviews for valid IDs; acceptance-map uses -ReviewId for multiple reviews.')
    'task-finish' = @("task-finish -WorkspacePath <task> [-DryRun] [-Format Json]", 'DryRun previews task artifacts and tracked learning registries. Finish before the final commit/push; finalization refreshes the report before sealing.')
    'task-start' = @("task-start -Intent '<task>' -PlannedPath <paths> -Criterion '<outcome>' [-ExcludedPath <forbidden regex>]", 'ExcludedPath forbids changes. Pre-existing unrelated files are handled by the task baseline; explicit PlannedPath defines the analysis scope.')
    'coverage-plan' = @("coverage-plan -PlannedPath <exact spec or test source> [-Format Json]", 'Angular specs produce existing package coverage scripts; C# tests produce focused project commands. Separate mixed frontend/backend requests.')
    brief = @("brief -Intent '<task>' [-PlannedPath <path[]>] [-CompiledIndexSource Sqlite] [-Compact]", 'Compiles affected scope, risk, instructions, tests, and review obligations.')
    research = @("research -Intent '<task>' [-PlannedPath <path[]>] [-ResearchPurpose Auto|Assessment|Implementation] [-CompiledIndexSource Sqlite] [-Compact] [-SkipHistory]", 'Ranks current-source evidence and Git precedents; explicit planned paths constrain the read set.')
    trace = @("trace -Query '<command, handler, route, or component>' [-TraceView Auto|Backend|Frontend] [-CompiledIndexSource Sqlite]", 'Traces an exact existing flow and abstains when no matching entry point exists.')
    ownership = @("ownership -ChangedPath <path[]> | ownership -Query '<intent>' [-Limit <1..50>] [-Format Text|Json]", 'Use an exact repository path for direct owners and downstream modules. Use a query to discover likely owners before you know the path.')
    'contract-consumers' = @('contract-consumers -Query <contract type> [-Fast] [-Format Text|Json]', 'For a C# type such as IRecentItemUsageRecorder, inspect the declaration, calls and registration sites. Fast uses an indexed shortlist. Omit it to scan current sources. Check unresolved names before planning edits.')
    'integration-scan' = @("integration-scan -Intent '<outcome>' [-PlannedPath <path[]>] [-ChangedPath <path[]>] [-Limit <1..50>] [-Format Text|Json]", 'Check inbound consumers, outgoing dependencies, side effects, background work and gaps. Use JSON for individual leads and inspect the relevant callers before widening scope.')
    'test-plan' = @("test-plan -Intent '<outcome>' [-PlannedPath <path[]>] [-ChangedPath <path[]>] [-Fast] [-Format Text|Json]", 'Pass confirmed paths to select focused checks. Use Fast for indexed leads and omit it for runnable commands. Use both -BaseRef and -HeadRef to plan from a committed change.')
    topology = @("topology [-Query '<bounded term>'] [-Limit <1..50>] [-CompiledIndexSource Sqlite] [-Format Text|Json]", 'Lists declared services, workers, HTTP clients, webhooks, jobs, and network-policy surfaces.')
    privacy = @("privacy [-Query '<term>'] [-PrivacyCategory all|credential|identity|health|financial|privateContent|logging|boundaries|external] [-PlannedPath <path[]>] [-RepositoryWide]", 'Returns candidate sensitive-data evidence; results remain review leads, not proof of runtime flow.')
    health = @("health [-HealthView all|drift|allowances|untracked|cycles|ambiguous|dead-candidates|spec-gaps|test-gaps|debt] [-Query '<term>'] | health -QualityArea Wiki [-Format Json]", 'Reads architecture-health categories. Wiki diagnosis includes runtime, disk/temp/cache observations and timing; workflow-metrics supplies the existing median/p95 operation baseline.')
    hotspots = @("hotspots [-QualityArea Product|Wiki|All] [-Query '<term>'] [-Limit <1..50>]", 'Ranks structural review leads; the score is not a defect finding.')
    'test-gaps' = @("test-gaps [-QualityArea Product|Wiki|All] [-Query '<term>'] [-Limit <1..50>]", 'Reports static direct-reference gaps and explicitly distinguishes them from measured execution coverage.')
}

$routeInfo = @{}
foreach ($name in $Command) {
    $route = $routes[$name]
    if (-not $route -or -not $tiers.ContainsKey($name)) { throw "Wiki command is not registered: $name" }
    $line = $route.Extent.StartLineNumber
    if (-not $routeInfo.ContainsKey($line)) {
        $inputs = @($route.FindAll({
            param($node)
            $node -is [Management.Automation.Language.VariableExpressionAst] -and $parameters.ContainsKey($node.VariablePath.UserPath)
        }, $true) | ForEach-Object { $_.VariablePath.UserPath } | Select-Object -Unique)
        if ($name -in @('status','next')) {
            # These two routes forward a literal list via Get-Variable.
            $inputs += @($route.FindAll({
                param($node)
                $node -is [Management.Automation.Language.StringConstantExpressionAst] -and $parameters.ContainsKey($node.Value)
            }, $true) | ForEach-Object Value | Where-Object { $_ -notin $inputs } | Select-Object -Unique)
        }
        $tools = @($route.FindAll({
            param($node)
            $node -is [Management.Automation.Language.StringConstantExpressionAst] -and $node.Value -match '^[\w-]+\.ps1$'
        }, $true) | ForEach-Object Value | Select-Object -Unique)
        $routeInfo[$line] = @{ inputs = $inputs; tools = $tools }
    }
    $info = $routeInfo[$line]
    $tierId = $tiers[$name]
    $groupId = $tierId
    if ($tierId -eq 'experimental') {
        $matchesForRoute = @($info.tools | Where-Object { $families.ContainsKey($_) })
        if ($matchesForRoute.Count -ne 1) { throw "Expected one classified implementation for $name." }
        $family = $families[$matchesForRoute[0]]
        $purpose = $family.purpose
        $groupId = $family.group
    } elseif (-not $help.ContainsKey($name)) {
        $topic = ($info.tools[0] -replace '-LlmWiki', ' ' -replace '\.ps1$', '' -creplace '(?<=[a-z])(?=[A-Z])', ' ')
        $purpose = "$topic. See the route for action-specific validation."
    }
    $usageKind = 'syntax'
    $usage = $name
    if ($help.ContainsKey($name)) {
        $usage, $purpose = $help[$name]
    } elseif ($info.tools -contains 'Read-LlmWikiCompiledIndex.ps1') {
        $usage = "$name [-Query '<term>'] [-Limit <1..50>] [-CheckFreshness] [-Format Text|Json]"
        $purpose = "Read the compiled $name index. Use -Check for a generation check."
    } elseif ($name -in @('graph-consumers', 'graph-relations', 'graph-symbol', 'graph-trace')) {
        $usage = "$name -Query '<symbol>' [-Limit <1..50>] [-Format Text|Json]"
        $purpose = "Inspect $($name.Substring(6)) for a symbol. This can refresh the local code graph."
    } elseif ($name -in @('plan', 'implementation-plan')) {
        $usage = "$name -Intent '<task>' [-ChangedPath <paths>] [-Format Text|Json]"
        $purpose = 'Prepare an implementation plan for the selected scope.'
    } else {
        $usageKind = 'route-inputs'
        $usage += ' ' + (($info.inputs | ForEach-Object { $parameters[$_] }) -join ' ')
    }
    $result = [pscustomobject]@{
        command = $name
        tier = $tierId
        group = $groupId
        usage = $usage
        usageKind = $usageKind
        purpose = $purpose
        parameters = $info.inputs
        tools = $info.tools
        routeLine = $line
    }
    if ($Format -eq 'Object') { $result; continue }
    if ($Format -eq 'Json') { $result | ConvertTo-Json -Depth 5; continue }
    Write-Host "FoodDiary LLM Wiki command: $name"
    Write-Host "Stability tier: $tierId"
    if ($tierId -eq 'experimental') { Write-Host "Group: $groupId" }
    if ($groupId -eq 'frozen') { Write-Host 'Compatibility only. Avoid new dependencies on this family.' }
    if ($result.usageKind -eq 'syntax') {
        Write-Host "Usage: ./.llm-wiki/wiki.ps1 $usage"
    } else {
        Write-Host "Route inputs (requirements vary by action): $usage"
    }
    Write-Host "Purpose: $purpose"
    Write-Host "Route: .llm-wiki/wiki.ps1:$line  $($info.tools -join ', ')"
}
