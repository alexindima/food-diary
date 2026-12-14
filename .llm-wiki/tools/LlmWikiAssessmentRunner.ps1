. (Join-Path $PSScriptRoot 'LlmWikiQueryCache.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiProcess.ps1')
Enable-LlmWikiStringDateJsonParsing

function Get-LlmWikiAssessmentDependencyPath {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string]$WorkspacePath,
        [Parameter(Mandatory)][string]$ToolName,
        [Parameter(Mandatory)][string]$Action,
        [Collections.Generic.HashSet[string]]$EvidenceRuntimes
    )

    $unconsumedOutputs = @()
    if ($ToolName -ne 'Manage-LlmWikiTaskWorkspace.ps1') {
        if ($ToolName -ne 'Manage-LlmWikiChangeCritique.ps1' -or $Action -eq 'assess') { $unconsumedOutputs += 'change-critique.json' }
        if ($ToolName -ne 'Manage-LlmWikiChangeCritique.ps1' -and ($ToolName -ne 'Manage-LlmWikiConfidenceLedger.ps1' -or $Action -eq 'assess')) { $unconsumedOutputs += 'confidence-ledger.json' }
    }
    # These assessments build a fresh receipt from the packet and their source
    # inputs. Verify reads the saved receipt. Status, confidence and critique
    # also inspect other reports, and the forecasts can read stored predictions.
    if ($Action -eq 'assess' -and $ToolName -in @(
        'Manage-LlmWikiPlanConformance.ps1', 'Manage-LlmWikiRequirementModel.ps1',
        'Manage-LlmWikiProofOfChange.ps1', 'Manage-LlmWikiImpactSimulation.ps1'
    )) {
        $unconsumedOutputs += @(
            'workspace.json', 'review-report.md', 'plan-conformance.json', 'requirement-model.json',
            'impact-simulation.json', 'proof-of-change.json', 'risk-calibration.json',
            'failure-prediction.json', 'verification-cost.json'
        )
    }

    # Proof also checks that every explicitly mapped test file exists.
    # Keep matching names in scope without hashing arbitrary paths from the matrix.
    if ($ToolName -eq 'Manage-LlmWikiProofOfChange.ps1' -and $Action -eq 'assess') {
        $matrixPath = Join-Path $RepositoryRoot "$WorkspacePath/acceptance-matrix.json"
        if (Test-Path -LiteralPath $matrixPath -PathType Leaf) {
            $matrix = Get-Content -LiteralPath $matrixPath -Raw | ConvertFrom-Json
            foreach ($criterion in $matrix.criteria) {
                if ($null -eq $criterion.mapping -or -not $criterion.mapping.PSObject.Properties['testPaths']) { continue }
                foreach ($path in $criterion.mapping.testPaths) {
                    $unconsumedOutputs = @($unconsumedOutputs -ne [IO.Path]::GetFileName([string]$path))
                }
            }
        }
    }

    # Exclude only root-level outputs. Keep every log, even when it shares a
    # name with a report. Explicit evidence references below take precedence.
    $directory = (Get-Item -LiteralPath (Join-Path $RepositoryRoot $WorkspacePath) -Force).FullName
    foreach ($file in Get-ChildItem -LiteralPath $directory -File -Recurse -Force) {
        if ($file.DirectoryName -eq $directory -and
            ($file.Name -match '^\.refresh-|\.execution\.lock$' -or $file.Name -cin $unconsumedOutputs)) { continue }
        $file.FullName.Substring($RepositoryRoot.Length + 1).Replace('\', '/')
    }
    foreach ($relativeRoot in @('.llm-wiki/knowledge', '.artifacts/llm-wiki/scheduler/quality-adjustments', '.artifacts/llm-wiki/scheduler/context-feedback', '.artifacts/llm-wiki/scheduler/dispatches')) {
        $absoluteRoot = Join-Path $RepositoryRoot $relativeRoot
        if (Test-Path -LiteralPath $absoluteRoot) { @(Get-ChildItem -LiteralPath $absoluteRoot -File -Filter '*.json' | ForEach-Object { $_.FullName.Substring($RepositoryRoot.Length + 1).Replace('\', '/') }) }
    }
    $evidenceFile = Join-Path $RepositoryRoot "$WorkspacePath/evidence.json"
    if (Test-Path -LiteralPath $evidenceFile) {
        $evidence = Get-Content -LiteralPath $evidenceFile -Raw | ConvertFrom-Json
        if ($evidence.PSObject.Properties['artifacts']) {
            foreach ($artifact in @($evidence.artifacts)) {
                if ($null -ne $artifact -and $artifact.PSObject.Properties['path']) { [string]$artifact.path }
            }
        }
        $items = @($evidence.checks) + @($evidence.reviews)
        if ($evidence.PSObject.Properties['supplementalChecks']) { $items += @($evidence.supplementalChecks) }
        foreach ($item in $items) {
            if ($null -eq $item -or -not $item.PSObject.Properties['lineage'] -or $null -eq $item.lineage) { continue }
            if ($null -ne $EvidenceRuntimes -and $item.lineage.PSObject.Properties['execution']) {
                $execution = $item.lineage.execution
                if ($null -ne $execution -and $execution.PSObject.Properties['runtime']) {
                    $null = $EvidenceRuntimes.Add([string]$execution.runtime)
                }
            }
            if ($item.lineage.PSObject.Properties['artifacts']) {
                foreach ($artifact in @($item.lineage.artifacts)) {
                    if ($null -ne $artifact -and $artifact.PSObject.Properties['path']) { [string]$artifact.path }
                }
            }
        }
    }
}

function Get-LlmWikiAssessmentRuntimeVersions {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string]$ToolName,
        [Parameter(Mandatory)][AllowEmptyCollection()][Collections.Generic.HashSet[string]]$EvidenceRuntimes
    )

    # PowerShell is already part of every query key. Plan and requirement
    # assessments read task files directly. Proof additionally validates the
    # recorded executions. Other stages can rebuild a packet or call them.
    $versions = [ordered]@{}
    if ($ToolName -in @('Manage-LlmWikiPlanConformance.ps1', 'Manage-LlmWikiRequirementModel.ps1')) { return $versions }
    $graph = $ToolName -ne 'Manage-LlmWikiProofOfChange.ps1'
    $names = @(foreach ($name in 'dotnet', 'node', 'npm', 'python', 'docker') {
        if (($graph -and $name -in 'dotnet', 'node') -or
            ($name -eq 'node' -and $EvidenceRuntimes.Contains('npm')) -or
            $EvidenceRuntimes.Contains($name)) { $name }
    })
    if ($names.Count -eq 0) { return $versions }

    # Use the same fixed command mapping and working directory as the worker.
    # Never execute a command name supplied by evidence.
    . (Join-Path $PSScriptRoot 'LlmWikiVerificationReceipts.ps1')
    Push-Location -LiteralPath $RepositoryRoot
    try {
        foreach ($name in $names) {
            try {
                $version = Get-LlmWikiEvidenceRuntimeVersion $name
                if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($version)) { return $null }
            } catch {
                # A probe failure disables reuse. The worker decides which
                # recorded checks are applicable to the current assessment.
                return $null
            }
            $versions[$name] = $version
        }
    } finally { Pop-Location }
    return $versions
}

function Invoke-LlmWikiAssessment {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$ToolName,
        [Parameter(Mandatory)][hashtable]$Arguments,
        [string]$Label = $ToolName,
        [ValidateRange(1, 60)][int]$HeartbeatSeconds = 10,
        [ValidateRange(1, 7200)][int]$TimeoutSeconds = 1800,
        [ValidateRange(1024, 134217728)][long]$MaximumOutputBytes = 67108864
    )
    $repository = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
    if ($ToolName -notmatch '^[A-Za-z0-9-]+\.ps1$') { throw 'Assessment tool must be a Wiki tool filename.' }
    $toolPath = Join-Path $PSScriptRoot $ToolName
    $callArguments = @{} + $Arguments
    $callArguments.Format = 'Json'
    $argumentIdentity = [ordered]@{}
    foreach ($key in @($callArguments.Keys | Sort-Object)) { $argumentIdentity[$key] = $callArguments[$key] }
    $action = [string]$callArguments.Action
    # No mutating command or application test execution is replayed here.
    $cacheable = $ToolName -in @('Manage-LlmWikiTaskWorkspace.ps1', 'Manage-LlmWikiRequirementModel.ps1', 'Manage-LlmWikiPlanConformance.ps1', 'Manage-LlmWikiProofOfChange.ps1', 'Manage-LlmWikiImpactSimulation.ps1', 'Manage-LlmWikiFailurePrediction.ps1', 'Manage-LlmWikiVerificationCost.ps1', 'Manage-LlmWikiChangeCritique.ps1', 'Manage-LlmWikiConfidenceLedger.ps1') -and $action -in @('assess', 'verify', 'status') -and -not $callArguments.ContainsKey('AsOfUtc') -and -not $callArguments.ContainsKey('PacketInput')
    $entry = $null
    if ($cacheable) {
        $workspace = [string]$callArguments.WorkspacePath
        if ([IO.Path]::IsPathRooted($workspace) -or $workspace.Replace('\', '/') -notmatch '^\.artifacts/llm-wiki/tasks/[^/]+$') { throw 'Assessment cache requires an owned task workspace.' }
        $runtimes = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        $dependencyOptions = @{ RepositoryRoot = $repository; WorkspacePath = $workspace; ToolName = $ToolName; Action = $action; EvidenceRuntimes = $runtimes }
        $dependencies = @(Get-LlmWikiAssessmentDependencyPath @dependencyOptions)
        $telemetryPath = $env:LLM_WIKI_VERIFICATION_TELEMETRY_PATH
        if (-not $telemetryPath) {
            $gitDirectory = if ($env:GIT_DIR) {
                (Invoke-LlmWikiGitCommand -RepositoryRoot $repository -Arguments @('rev-parse', '--absolute-git-dir')).Lines[0].Trim()
            } else {
                Get-LlmWikiGitDirectory $repository
            }
            $telemetryPath = Join-Path $gitDirectory 'llm-wiki/verification-telemetry.json'
        }
        if (-not [IO.Path]::IsPathRooted($telemetryPath)) { $telemetryPath = Join-Path $repository $telemetryPath }
        # Telemetry readers initialize an absent registry. Establish that empty
        # baseline before hashing, so first use is not mistaken for input drift.
        if ($ToolName -in @('Manage-LlmWikiTaskWorkspace.ps1', 'Manage-LlmWikiFailurePrediction.ps1', 'Manage-LlmWikiVerificationCost.ps1', 'Manage-LlmWikiChangeCritique.ps1', 'Manage-LlmWikiConfidenceLedger.ps1') -and
            -not (Test-Path -LiteralPath $telemetryPath -PathType Leaf)) {
            $telemetry = & (Join-Path $PSScriptRoot 'Manage-LlmWikiVerificationTelemetry.ps1') metrics -RegistryPath $telemetryPath -Format Json | ConvertFrom-Json
            if (-not $telemetry.valid) { throw 'Unable to initialize the assessment telemetry baseline.' }
        }
        $configuration = @(Get-ChildItem Env: | Where-Object Name -like 'LLM_WIKI_*' | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join "`n"
        $environment = [ordered]@{
            os = [Runtime.InteropServices.RuntimeInformation]::OSDescription
            architecture = [string][Runtime.InteropServices.RuntimeInformation]::OSArchitecture
            framework = [Runtime.InteropServices.RuntimeInformation]::FrameworkDescription
            versions = Get-LlmWikiAssessmentRuntimeVersions $repository $ToolName $runtimes
            telemetryPath = $telemetryPath
            telemetryHash = Get-LlmWikiFileSha256 $telemetryPath
            configurationHash = Get-LlmWikiSha256 $(if ($configuration) { $configuration } else { '<none>' })
        }
        $cacheArguments = @{ tool = $ToolName; arguments = $argumentIdentity; environment = $environment }
        $cached = $null
        if ($null -ne $environment.versions) {
            $entry = Get-LlmWikiQueryCacheEntry -RepositoryRoot $repository -Namespace 'task-assessments' -Arguments $cacheArguments -DependencyPath $dependencies
            $cached = Read-LlmWikiQueryCache $entry
        } else {
            Write-Verbose 'Assessment cache bypassed because a runtime version was unavailable.'
        }
        if ($null -ne $cached) {
            try {
                $envelope = $cached | ConvertFrom-Json
                if ($envelope.inputFingerprint -ceq $entry.fingerprint -and $envelope.outputHash -ceq (Get-LlmWikiSha256 $envelope.outputJson)) {
                    $replayed = $envelope.outputJson | ConvertFrom-Json
                    Write-Host "Task stage: $Label — reused successful assessment; source, policy, runtime and evidence hashes unchanged."
                    return $replayed
                }
            } catch { }
        }
    }
    $runId = [guid]::NewGuid().ToString('N')
    $runRoot = Join-Path $repository ".artifacts/llm-wiki/assessment-runs/$runId"
    $null = [IO.Directory]::CreateDirectory($runRoot)
    $argumentsPath = Join-Path $runRoot 'arguments.json'
    $outputPath = Join-Path $runRoot 'output.json'
    $resultPath = Join-Path $runRoot 'result.json'
    $logPath = Join-Path $runRoot 'stage.log'
    $serializable = @{}
    foreach ($key in $callArguments.Keys) { $serializable[$key] = if ($callArguments[$key] -is [Management.Automation.SwitchParameter]) { [bool]$callArguments[$key] } else { $callArguments[$key] } }
    [IO.File]::WriteAllText($argumentsPath, ($serializable | ConvertTo-Json -Depth 30 -Compress), [Text.UTF8Encoding]::new($false))
    $reason = if ($null -ne $entry) { $entry.missReason } else { 'execution required' }
    if ($reason -eq 'dependent Wiki indexes changed') { $reason = 'task inputs or Wiki dependencies changed' }
    Write-Host "Task stage: $Label — starting ($reason). Log: $logPath"
    $startInfo = [Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = (Get-Process -Id $PID).Path
    $startInfo.WorkingDirectory = $repository
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $worker = Join-Path $PSScriptRoot 'Invoke-LlmWikiObservedStage.ps1'
    $startInfo.Arguments = "-NoLogo -NoProfile -File `"$worker`" -ToolPath `"$toolPath`" -ArgumentsPath `"$argumentsPath`" -StageName `"$ToolName`" -LogPath `"$logPath`" -ResultPath `"$resultPath`" -OutputPath `"$outputPath`""
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $startInfo
    $stopwatch = [Diagnostics.Stopwatch]::StartNew()
    $started = $false
    $stdout = $null; $stderr = $null
    $stdoutFile = $null; $stderrFile = $null
    $outputFiles = @('stdout.log', 'stderr.log', 'output.json', 'result.json', 'stage.log') | ForEach-Object { Join-Path $runRoot $_ }
    function Assert-AssessmentOutputBudget {
        $totalBytes = 0L
        foreach ($path in $outputFiles) {
            if ([IO.File]::Exists($path)) { $totalBytes += [IO.FileInfo]::new($path).Length }
        }
        if ($totalBytes -gt $MaximumOutputBytes) { throw "Task stage output exceeded $MaximumOutputBytes bytes: $Label. Log: $logPath" }
    }
    try {
        $stdoutFile = [IO.File]::Open((Join-Path $runRoot 'stdout.log'), [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
        $stderrFile = [IO.File]::Open((Join-Path $runRoot 'stderr.log'), [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
        if (-not $process.Start()) { throw "Unable to start $Label." }
        $started = $true
        $stdout = $process.StandardOutput.BaseStream.CopyToAsync($stdoutFile)
        $stderr = $process.StandardError.BaseStream.CopyToAsync($stderrFile)
        $nextHeartbeat = $HeartbeatSeconds
        $null = $process.StartTime
        while (-not $process.HasExited -or -not $stdout.IsCompleted -or -not $stderr.IsCompleted) {
            if ($stopwatch.Elapsed.TotalSeconds -ge $nextHeartbeat) {
                $lastProgress = @(Get-Content -LiteralPath $logPath -Tail 8 -ErrorAction SilentlyContinue | Where-Object { $_ -match '^Task stage:' } | Select-Object -Last 1) -join ''
                Write-Host "Task stage: $Label — running, $([int]$stopwatch.Elapsed.TotalSeconds)s elapsed; waiting for worker. $lastProgress Log: $logPath"
                $nextHeartbeat += $HeartbeatSeconds
            }
            if ($stopwatch.Elapsed.TotalSeconds -ge $TimeoutSeconds) { throw "Task stage timed out: $Label after ${TimeoutSeconds}s. Log: $logPath" }
            Assert-AssessmentOutputBudget
            Start-Sleep -Milliseconds 100
        }
        $null = $stdout.GetAwaiter().GetResult(); $null = $stderr.GetAwaiter().GetResult()
        Assert-AssessmentOutputBudget
        $stdoutFile.Dispose(); $stderrFile.Dispose()
        $errorText = [IO.File]::ReadAllText((Join-Path $runRoot 'stderr.log'))
        $stageResult = if (Test-Path -LiteralPath $resultPath) { Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json } else { $null }
        if ($process.ExitCode -ne 0 -or $null -eq $stageResult -or $stageResult.status -ne 'passed' -or -not (Test-Path -LiteralPath $outputPath)) {
            throw "Task stage failed: $Label. $($stageResult.detail) $errorText Log: $logPath"
        }
        $json = [IO.File]::ReadAllText($outputPath)
        $result = $json | ConvertFrom-Json
        $successful = $null -ne $result -and (($result.PSObject.Properties['valid'] -and $result.valid -eq $true) -or ($result.PSObject.Properties['verdict'] -and $result.verdict -eq 'ready'))
        foreach ($member in @('critique', 'ledger')) {
            if ($null -ne $result -and $result.PSObject.Properties[$member] -and $result.$member.verdict -in @('blocked', 'reject', 'request-changes')) { $successful = $false }
        }
        if ($null -ne $entry -and $successful) {
            $environment.telemetryHash = Get-LlmWikiFileSha256 $telemetryPath
            # Re-enumerate to catch newly added evidence as well as edited files.
            $runtimes.Clear()
            $dependencies = @(Get-LlmWikiAssessmentDependencyPath @dependencyOptions)
            $environment.versions = Get-LlmWikiAssessmentRuntimeVersions $repository $ToolName $runtimes
            $after = Get-LlmWikiQueryCacheEntry -RepositoryRoot $repository -Namespace 'task-assessments' -Arguments $cacheArguments -DependencyPath $dependencies
            if ($after.fingerprint -cne $entry.fingerprint) { throw "Assessment inputs changed while $Label was running; discard this result and rerun the stage. Log: $logPath" }
            $envelope = @{ inputFingerprint = $entry.fingerprint; outputHash = Get-LlmWikiSha256 $json; outputJson = $json } | ConvertTo-Json -Compress
            Write-LlmWikiQueryCache -Entry $entry -Content $envelope
        }
        Write-Host "Task stage: $Label — completed in $([Math]::Round($stopwatch.Elapsed.TotalSeconds, 1))s; successful=$successful."
        return $result
    } finally {
        if ($started -and (-not $process.HasExited -or $null -eq $stdout -or $null -eq $stderr -or -not $stdout.IsCompleted -or -not $stderr.IsCompleted)) {
            Stop-LlmWikiProcessTree $process
            $process.StandardOutput.Dispose(); $process.StandardError.Dispose()
        }
        $process.Dispose()
        if ($stdoutFile) { $stdoutFile.Dispose() }; if ($stderrFile) { $stderrFile.Dispose() }
        [IO.File]::Delete($argumentsPath)
    }
}
