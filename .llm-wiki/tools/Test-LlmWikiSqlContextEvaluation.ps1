[CmdletBinding()]
param(
    [ValidateRange(1, 4)][int]$MaxConcurrency = 4,
    [ValidateRange(1, 4)][int]$RuntimeMaxConcurrency = 2
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$corpusFiles = @(Get-ChildItem (Join-Path $PSScriptRoot '../evals') -Filter 'context-search*.json')
foreach ($corpusFile in $corpusFiles) {
    $corpus = Get-Content -LiteralPath $corpusFile.FullName -Raw | ConvertFrom-Json
    foreach ($case in $corpus.cases) {
        $sourcePaths = @($case.expectedPaths)
        $acceptedPathsProperty = $case.PSObject.Properties['acceptedPaths']
        if ($null -ne $acceptedPathsProperty) { $sourcePaths += @($acceptedPathsProperty.Value) }
        foreach ($expectedPath in $sourcePaths | Where-Object { $_ }) {
            if (-not (Test-Path -LiteralPath (Join-Path $repositoryRoot $expectedPath) -PathType Leaf)) {
                throw "Retrieval fixture '$($corpusFile.Name)/$($case.id)' references missing source '$expectedPath'. Update the owner path after extraction before evaluating ranking."
            }
        }
    }
}
. (Join-Path $PSScriptRoot 'LlmWikiCorpusEvaluation.ps1')
& (Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1') build -Format Json | Out-Null
if (-not $?) { throw 'Unable to prepare the context-search evaluation graph.' }
$pool = Invoke-LlmWikiCorpusEvaluation -RepositoryRoot $repositoryRoot -CorpusPath $corpusFiles.FullName -MaxConcurrency $MaxConcurrency
$consumedCorpora = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
Write-Host "Evaluated $($pool.CorpusCount) retrieval corpora in $([Math]::Round($pool.DurationSeconds, 2))s (peak workers $($pool.PeakConcurrency))."
foreach ($timing in $pool.CorpusTimings) {
    Write-Host "Retrieval corpus timing: $($timing.corpus); cases=$($timing.caseCount); seconds=$($timing.durationSeconds)"
}
function Invoke-ContextCorpus {
    param([string]$CorpusPath)
    $label = if ($CorpusPath) { [IO.Path]::GetFileName($CorpusPath) } else { 'context-search.json' }
    Write-Host "Checking retrieval corpus: $label"
    if (-not $CorpusPath) { $CorpusPath = Join-Path $PSScriptRoot '../evals/context-search.json' }
    $path = (Resolve-Path -LiteralPath $CorpusPath).Path
    if (-not $pool.Evaluations.ContainsKey($path)) { throw "Missing corpus evaluation: $label" }
    if (-not $consumedCorpora.Add($path)) { throw "Corpus evaluation consumed twice: $label" }
    $pool.Evaluations[$path]
}
$primaryEvaluation = Invoke-ContextCorpus | ConvertFrom-Json
$maintenanceCorpus = Join-Path $PSScriptRoot '../evals/context-search-maintenance-regression.json'
$maintenanceEvaluation = Invoke-ContextCorpus -CorpusPath $maintenanceCorpus | ConvertFrom-Json
if (-not $maintenanceEvaluation.passed) { throw 'Wiki maintenance retrieval regression failed; inspect the per-case results.' }
$challengeCorpus = Join-Path $PSScriptRoot '../evals/context-search-holdout.json'
$challengeEvaluation = Invoke-ContextCorpus -CorpusPath $challengeCorpus | ConvertFrom-Json
$generalizationCorpus = Join-Path $PSScriptRoot '../evals/context-search-generalization.json'
$generalizationEvaluation = Invoke-ContextCorpus -CorpusPath $generalizationCorpus | ConvertFrom-Json
$mailRegressionCorpus = Join-Path $PSScriptRoot '../evals/context-search-mail-regression.json'
$mailRegressionEvaluation = Invoke-ContextCorpus -CorpusPath $mailRegressionCorpus | ConvertFrom-Json
$validationCorpus = Join-Path $PSScriptRoot '../evals/context-search-validation.json'
$validationEvaluation = Invoke-ContextCorpus -CorpusPath $validationCorpus | ConvertFrom-Json
$imageWikiRegressionCorpus = Join-Path $PSScriptRoot '../evals/context-search-image-wiki-regression.json'
$imageWikiRegressionEvaluation = Invoke-ContextCorpus -CorpusPath $imageWikiRegressionCorpus | ConvertFrom-Json
$businessWikiRegressionCorpus = Join-Path $PSScriptRoot '../evals/context-search-business-wiki-regression.json'
$businessWikiRegressionEvaluation = Invoke-ContextCorpus -CorpusPath $businessWikiRegressionCorpus | ConvertFrom-Json
$securityRegressionCorpus = Join-Path $PSScriptRoot '../evals/context-search-security-regression.json'
$securityRegressionEvaluation = Invoke-ContextCorpus -CorpusPath $securityRegressionCorpus | ConvertFrom-Json
$probeCorpus = Join-Path $PSScriptRoot '../evals/context-search-probe.json'
$probeEvaluation = Invoke-ContextCorpus -CorpusPath $probeCorpus | ConvertFrom-Json
$probe2Corpus = Join-Path $PSScriptRoot '../evals/context-search-probe-2.json'
$probe2Evaluation = Invoke-ContextCorpus -CorpusPath $probe2Corpus | ConvertFrom-Json
$probe3Corpus = Join-Path $PSScriptRoot '../evals/context-search-probe-3.json'
$probe3Evaluation = Invoke-ContextCorpus -CorpusPath $probe3Corpus | ConvertFrom-Json
$probe4Corpus = Join-Path $PSScriptRoot '../evals/context-search-probe-4.json'
$probe4Evaluation = Invoke-ContextCorpus -CorpusPath $probe4Corpus | ConvertFrom-Json
$probe5Corpus = Join-Path $PSScriptRoot '../evals/context-search-probe-5.json'
$probe5Evaluation = Invoke-ContextCorpus -CorpusPath $probe5Corpus | ConvertFrom-Json
$probe6Corpus = Join-Path $PSScriptRoot '../evals/context-search-probe-6.json'
$probe6Evaluation = Invoke-ContextCorpus -CorpusPath $probe6Corpus | ConvertFrom-Json
$probe7Corpus = Join-Path $PSScriptRoot '../evals/context-search-probe-7.json'
$probe7Evaluation = Invoke-ContextCorpus -CorpusPath $probe7Corpus | ConvertFrom-Json
$retirementHoldoutCorpusPath = Join-Path $PSScriptRoot '../evals/context-search-holdout-100.json'
$retirementHoldoutCorpus = [IO.File]::ReadAllText(
    (Resolve-Path -LiteralPath $retirementHoldoutCorpusPath).Path,
    [Text.Encoding]::UTF8) | ConvertFrom-Json
$retirementHoldoutEvaluation = Invoke-ContextCorpus `
    -CorpusPath $retirementHoldoutCorpusPath `
    | ConvertFrom-Json
$unseenCorpusPath = Join-Path $PSScriptRoot '../evals/context-search-unseen-20260826.json'
$unseenEvaluation = Invoke-ContextCorpus `
    -CorpusPath $unseenCorpusPath `
    | ConvertFrom-Json
$postFixControlCorpusPath = Join-Path $PSScriptRoot '../evals/context-search-postfix-control-30.json'
$postFixControlCorpus = [IO.File]::ReadAllText(
    (Resolve-Path -LiteralPath $postFixControlCorpusPath).Path,
    [Text.Encoding]::UTF8) | ConvertFrom-Json
$postFixControlEvaluation = Invoke-ContextCorpus `
    -CorpusPath $postFixControlCorpusPath `
    | ConvertFrom-Json
$postTuneControlCorpusPath = Join-Path $PSScriptRoot '../evals/context-search-posttune-control-30.json'
$postTuneControlCorpus = [IO.File]::ReadAllText(
    (Resolve-Path -LiteralPath $postTuneControlCorpusPath).Path,
    [Text.Encoding]::UTF8) | ConvertFrom-Json
$postTuneControlEvaluation = Invoke-ContextCorpus `
    -CorpusPath $postTuneControlCorpusPath `
    | ConvertFrom-Json
$controlTop1Rate = ([double]$postFixControlEvaluation.metrics.top1Rate + [double]$postTuneControlEvaluation.metrics.top1Rate) / 2
$blindTop1Rate = [double]$retirementHoldoutEvaluation.metrics.top1Rate
if (($controlTop1Rate - $blindTop1Rate) -gt 0.25) {
    throw "Context ranking shows likely control-corpus overfitting: controls=$([Math]::Round($controlTop1Rate, 4)), blind=$blindTop1Rate."
}
$rankingPolicy = Get-Content (Join-Path $PSScriptRoot '../policies/context-search-ranking.json') -Raw | ConvertFrom-Json
$normalizationRuleCount = @($rankingPolicy.queryTermExpansions.PSObject.Properties).Count +
    @($rankingPolicy.queryPrefixExpansions.PSObject.Properties).Count + @($rankingPolicy.queryContextExpansions).Count
$rankingRuleCount = @($rankingPolicy.pathBoosts).Count + @($rankingPolicy.identityBoosts).Count +
    @($rankingPolicy.structuralRoleBoosts).Count
if ($normalizationRuleCount -gt 400 -or $rankingRuleCount -gt 400 -or
    ($normalizationRuleCount + $rankingRuleCount) -gt 700 -or $null -eq $rankingPolicy.genericAffinities) {
    throw "Context search exceeded its staged complexity budget or lost generic affinities: normalization=$normalizationRuleCount/400; ranking=$rankingRuleCount/400; combined=$($normalizationRuleCount + $rankingRuleCount)/700."
}
$conversationalCorpus = Join-Path $PSScriptRoot '../evals/context-search-conversational.json'
$conversationalEvaluation = Invoke-ContextCorpus -CorpusPath $conversationalCorpus | ConvertFrom-Json
$conversationalParaphrases = Invoke-ContextCorpus -CorpusPath (Join-Path $PSScriptRoot '../evals/context-search-conversational-paraphrases.json') | ConvertFrom-Json
if ($consumedCorpora.Count -ne $pool.CorpusCount) {
    throw 'A context-search corpus was evaluated without being registered in the quality assertions.'
}
$allEvaluations = @($mailRegressionEvaluation, $primaryEvaluation, $challengeEvaluation, $generalizationEvaluation, $validationEvaluation, $imageWikiRegressionEvaluation, $securityRegressionEvaluation, $probeEvaluation, $probe2Evaluation, $probe3Evaluation, $probe4Evaluation, $probe5Evaluation, $probe6Evaluation, $probe7Evaluation)
# Persist per-case rankings before enforcing thresholds so CI failures are actionable.
$failedEvaluations = @(@($allEvaluations) + @($businessWikiRegressionEvaluation, $conversationalEvaluation, $conversationalParaphrases,
    $retirementHoldoutEvaluation, $unseenEvaluation) | Where-Object { -not $_.passed -or $_.liveRegressionPassed -eq $false -or $_.switchReady -eq $false })
if ($failedEvaluations.Count -gt 0) {
    $diagnosticRoot = Join-Path $PSScriptRoot '../../.artifacts/llm-wiki/context-evaluation'
    $null = New-Item -ItemType Directory -Path $diagnosticRoot -Force
    foreach ($failedEvaluation in $failedEvaluations) {
        $diagnosticPath = Join-Path $diagnosticRoot ([IO.Path]::GetFileName([string]$failedEvaluation.corpusPath))
        [IO.File]::WriteAllText($diagnosticPath, ($failedEvaluation | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false))
        Write-Host "Context evaluation failure details: $diagnosticPath"
        Write-Host "Corpus $([IO.Path]::GetFileName([string]$failedEvaluation.corpusPath)): top1=$($failedEvaluation.metrics.top1Count)/$($failedEvaluation.caseCount); gaps=$($failedEvaluation.liveRegressionGaps -join '; ')"
        foreach ($miss in @($failedEvaluation.results | Where-Object { -not $_.top1 })) {
            $actual = @($miss.topCandidates | Select-Object -First 1)
            Write-Host "Retrieval miss $($miss.id): rank=$($miss.rank); confidence=$($miss.topCandidateConfidence); ambiguous=$($miss.topCandidateAmbiguous); expected=$($miss.expectedPaths -join ', '); actual=$($actual.path -join ', ')"
        }
    }
}
if (-not [bool]$retirementHoldoutEvaluation.liveRegressionPassed) {
    throw "Independent 100-case holdout live regression gate failed: $($retirementHoldoutEvaluation.liveRegressionGaps -join '; ')."
}
if (-not [bool]$unseenEvaluation.liveRegressionPassed -or -not [bool]$unseenEvaluation.passed) {
    throw "Target-aware unseen context regression gate failed: $($unseenEvaluation.liveRegressionGaps -join '; ')."
}
if (-not $conversationalEvaluation.passed -or -not $conversationalParaphrases.passed) {
    throw "Conversational retrieval regression: primary=$($conversationalEvaluation.metrics.top10Count)/$($conversationalEvaluation.caseCount), paraphrases=$($conversationalParaphrases.metrics.top10Count)/$($conversationalParaphrases.caseCount)."
}
foreach ($evaluation in $allEvaluations) {
    if (-not $evaluation.passed) {
        # The evaluator's misses collection excludes results ranked 2 through 10.
        $missRanks = @($evaluation.results | Where-Object { -not $_.top1 } | ForEach-Object {
                $rank = if ($null -eq $_.rank) { 'unranked' } else { $_.rank }
                "$($_.id)=$rank"
            })
        $metrics = $evaluation.metrics
        $thresholds = $evaluation.thresholds
        throw "SQL context evaluation missed its thresholds for '$($evaluation.corpusPath)' with top1=$($metrics.top1Rate) (min $($thresholds.minimumTop1Rate)), top10=$($metrics.top10Rate) (min $($thresholds.minimumTop10Rate)), MRR=$($metrics.meanReciprocalRank) (min $($thresholds.minimumMeanReciprocalRank)). Non-top-1 ranks [$($missRanks -join ', ')]."
    }
}
if (-not $businessWikiRegressionEvaluation.passed) {
    throw "Business and Wiki regression corpus missed its thresholds: top1=$($businessWikiRegressionEvaluation.metrics.top1Rate), top10=$($businessWikiRegressionEvaluation.metrics.top10Rate), MRR=$($businessWikiRegressionEvaluation.metrics.meanReciprocalRank)."
}
foreach ($evaluation in @($primaryEvaluation, $challengeEvaluation)) {
    if (-not $evaluation.switchReady) {
        throw "SQL context evaluation did not meet switch criteria for '$($evaluation.corpusPath)': $($evaluation.switchGaps -join '; ')."
    }
    if ($null -eq $evaluation.switchCriteria) { throw "SQL context evaluation did not report switch criteria for '$($evaluation.corpusPath)'." }
}
if ([int]$primaryEvaluation.caseCount -lt 60) { throw 'Primary SQL context evaluation must contain at least 60 representative cases.' }
if ([int]$challengeEvaluation.caseCount -lt 40) { throw 'Challenge SQL context evaluation must contain at least 40 independently authored cases.' }
if ([int]$generalizationEvaluation.caseCount -lt 70) { throw 'Generalization SQL context evaluation must contain at least 70 frozen cases.' }
if ([int]$validationEvaluation.caseCount -lt 50) { throw 'Validation SQL context evaluation must contain at least 50 frozen cases.' }
if ([int]$imageWikiRegressionEvaluation.caseCount -lt 30) { throw 'Image and Wiki regression evaluation must contain at least 30 frozen cases.' }
if ([int]$businessWikiRegressionEvaluation.caseCount -lt 20) { throw 'Business and Wiki regression evaluation must contain at least 20 frozen cases.' }
if ([int]$securityRegressionEvaluation.caseCount -ne 10) { throw 'Security-boundary regression evaluation must preserve exactly ten focused cases.' }
if ([int]$probeEvaluation.caseCount -lt 30) { throw 'Promoted probe SQL context evaluation must contain at least 30 frozen cases.' }
if ([int]$probe2Evaluation.caseCount -lt 30) { throw 'Second promoted probe SQL context evaluation must contain at least 30 frozen cases.' }
if ([int]$probe3Evaluation.caseCount -lt 30) { throw 'Third promoted probe SQL context evaluation must contain at least 30 frozen cases.' }
if ([int]$probe4Evaluation.caseCount -lt 30) { throw 'Fourth promoted probe SQL context evaluation must contain at least 30 frozen cases.' }
if ([int]$probe5Evaluation.caseCount -lt 40) { throw 'Fifth promoted probe SQL context evaluation must contain at least 40 frozen cases.' }
if ([int]$probe6Evaluation.caseCount -lt 30) { throw 'Sixth promoted probe SQL context evaluation must contain at least 30 frozen cases.' }
if ([int]$probe7Evaluation.caseCount -lt 40) { throw 'Seventh promoted probe SQL context evaluation must contain at least 40 frozen cases.' }
$expectedProbe7Cohorts = @('adjacent-role-disambiguation', 'behavior-to-test', 'conversational-ru', 'mixed-ru-en', 'wiki-intent')
if (@($probe7Evaluation.cohortMetrics).Count -ne $expectedProbe7Cohorts.Count -or
    @(Compare-Object $expectedProbe7Cohorts @($probe7Evaluation.cohortMetrics.cohort)).Count -ne 0) {
    throw 'Seventh promoted probe SQL context evaluation did not preserve its five methodology cohorts.'
}
foreach ($cohortMetric in @($probe7Evaluation.cohortMetrics)) {
    if ([int]$cohortMetric.caseCount -ne 8 -or [int]$cohortMetric.top1Count -ne 8) {
        throw "Seventh promoted probe cohort '$($cohortMetric.cohort)' must retain 8/8 top-1 cases."
    }
}
$retirementHoldoutCases = @($retirementHoldoutCorpus.cases)
if ($retirementHoldoutCases.Count -ne 100) {
    throw 'Independent JSON fallback retirement holdout must preserve exactly 100 frozen cases.'
}
$expectedRetirementCohorts = @(
    'adjacent-role-disambiguation',
    'api-transport',
    'behavior-to-test',
    'conversational-ru',
    'domain-invariants',
    'frontend',
    'integrations-jobs',
    'mixed-ru-en',
    'persistence',
    'wiki-tooling')
$retirementCohorts = @($retirementHoldoutCases | Group-Object cohort | Sort-Object Name)
if ($retirementCohorts.Count -ne $expectedRetirementCohorts.Count -or
    @(Compare-Object $expectedRetirementCohorts @($retirementCohorts.Name)).Count -ne 0 -or
    @($retirementCohorts | Where-Object Count -ne 10).Count -ne 0) {
    throw 'Independent JSON fallback retirement holdout must preserve ten methodology cohorts with ten cases each.'
}
$duplicateRetirementIds = @($retirementHoldoutCases | Group-Object id | Where-Object Count -gt 1)
$retirementPrimaryTargets = @($retirementHoldoutCases | ForEach-Object { [string]@($_.expectedPaths)[0] })
$duplicateRetirementTargets = @($retirementPrimaryTargets | Group-Object | Where-Object Count -gt 1)
if ($duplicateRetirementIds.Count -gt 0 -or $duplicateRetirementTargets.Count -gt 0) {
    throw 'Independent JSON fallback retirement holdout must preserve unique case IDs and primary targets.'
}
$promotedExpectedPaths = @($allEvaluations.results.expectedPaths | ForEach-Object { [string]$_ } | Sort-Object -Unique)
$reusedRetirementTargets = @($retirementPrimaryTargets | Where-Object { $_ -in $promotedExpectedPaths })
if ($reusedRetirementTargets.Count -gt 0) {
    throw "Independent JSON fallback retirement holdout reused promoted targets: $($reusedRetirementTargets -join ', ')."
}
$repositoryRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$missingRetirementTargets = @($retirementPrimaryTargets | Where-Object {
        -not (Test-Path -LiteralPath (Join-Path $repositoryRoot $_))
    })
if ($missingRetirementTargets.Count -gt 0) {
    throw "Independent JSON fallback retirement holdout targets are missing: $($missingRetirementTargets -join ', ')."
}
if ([int]$retirementHoldoutCorpus.blindBaseline.node.top1Count -ne 21 -or
    [int]$retirementHoldoutCorpus.blindBaseline.node.top10Count -ne 61 -or
    [double]$retirementHoldoutCorpus.blindBaseline.node.meanReciprocalRank -ne 0.3404 -or
    [int]$retirementHoldoutCorpus.blindBaseline.parity.exactRankAndTop5Differences -ne 0) {
    throw 'Independent JSON fallback retirement holdout must retain its frozen blind baseline and parity evidence.'
}
if ([int]$retirementHoldoutCorpus.postFixEvaluation.node.top1Count -ne 57 -or
    [int]$retirementHoldoutCorpus.postFixEvaluation.node.top10Count -ne 100 -or
    [double]$retirementHoldoutCorpus.postFixEvaluation.node.meanReciprocalRank -ne 0.719 -or
    [int]$retirementHoldoutCorpus.postFixEvaluation.parity.exactRankDifferences -ne 0 -or
    [int]$retirementHoldoutCorpus.postFixEvaluation.parity.top5Differences -ne 0) {
    throw 'Independent JSON fallback retirement holdout must retain its post-fix quality and parity evidence.'
}
$runtimeRetirementEvidence = $retirementHoldoutCorpus.runtimeRetirementEvidence
$runtimeSampleCount = [int]$runtimeRetirementEvidence.sampleCount
$runtimeSqlitePrimaryCount = [int]$runtimeRetirementEvidence.sqlitePrimaryCount
$runtimeSqliteUnavailableCount = [int]$runtimeRetirementEvidence.sqliteUnavailableCount
$runtimeJsonFallbackCount = [int]$runtimeRetirementEvidence.jsonFallbackCount
$runtimeMaximumFallbackRate = [double]$runtimeRetirementEvidence.maximumJsonFallbackRate
$runtimeMinimumSampleCount = [int]$runtimeRetirementEvidence.minimumSampleCount
$expectedRuntimeFallbackRate = if ($runtimeSampleCount -eq 0) {
    0.0
} else {
    [Math]::Round(
        $runtimeJsonFallbackCount / $runtimeSampleCount,
        4,
        [MidpointRounding]::AwayFromZero)
}
$runtimeRequiredSampleCount = [Math]::Max(
    $runtimeMinimumSampleCount,
    $(if ($runtimeJsonFallbackCount -eq 0) {
            $runtimeMinimumSampleCount
        } else {
            [Math]::Ceiling($runtimeJsonFallbackCount / $runtimeMaximumFallbackRate)
        }))
$expectedAdditionalRuntimeSamples = [Math]::Max(0, $runtimeRequiredSampleCount - $runtimeSampleCount)
if ($runtimeSampleCount -ne
        $runtimeSqlitePrimaryCount + $runtimeSqliteUnavailableCount + $runtimeJsonFallbackCount -or
    [double]$runtimeRetirementEvidence.jsonFallbackRate -ne $expectedRuntimeFallbackRate -or
    [int]$runtimeRetirementEvidence.refreshAttemptCount -ne
        [int]$runtimeRetirementEvidence.refreshSuccessCount + [int]$runtimeRetirementEvidence.refreshFailureCount -or
    [int]$runtimeRetirementEvidence.consecutiveSqlitePrimaryCount -gt $runtimeSqlitePrimaryCount -or
    [int]$runtimeRetirementEvidence.minimumAdditionalSqlitePrimarySamplesRequired -ne
        $expectedAdditionalRuntimeSamples) {
    throw 'Committed runtime fallback-retirement evidence is internally inconsistent.'
}
$postFixControlCases = @($postFixControlCorpus.cases)
$postFixControlTargets = @($postFixControlCases | ForEach-Object { [string]@($_.expectedPaths)[0] })
if ($postFixControlCases.Count -ne 30 -or
    @($postFixControlCases.id | Sort-Object -Unique).Count -ne 30 -or
    @($postFixControlTargets | Sort-Object -Unique).Count -ne 30) {
    throw 'Post-fix control corpus must preserve 30 unique cases and targets.'
}
$reusedPostFixControlTargets = @($postFixControlTargets | Where-Object {
        $_ -in $promotedExpectedPaths -or $_ -in $retirementPrimaryTargets
    })
if ($reusedPostFixControlTargets.Count -gt 0) {
    throw "Post-fix control corpus reused earlier targets: $($reusedPostFixControlTargets -join ', ')."
}
$missingPostFixControlTargets = @($postFixControlTargets | Where-Object {
        -not (Test-Path -LiteralPath (Join-Path $repositoryRoot $_))
    })
if ($missingPostFixControlTargets.Count -gt 0) {
    throw "Post-fix control corpus targets are missing: $($missingPostFixControlTargets -join ', ')."
}
if ([int]$postFixControlCorpus.blindBaseline.node.top1Count -ne 17 -or
    [int]$postFixControlCorpus.blindBaseline.node.top10Count -ne 29 -or
    [double]$postFixControlCorpus.blindBaseline.node.meanReciprocalRank -ne 0.7079) {
    throw 'Post-fix control corpus must retain its frozen first-run baseline.'
}
if ([int]$postFixControlCorpus.postFixEvaluation.node.top1Count -ne 27 -or
    [int]$postFixControlCorpus.postFixEvaluation.node.top10Count -ne 30 -or
    [double]$postFixControlCorpus.postFixEvaluation.node.meanReciprocalRank -ne 0.95 -or
    [int]$postFixControlCorpus.postFixEvaluation.parity.exactRankDifferences -ne 0 -or
    [int]$postFixControlCorpus.postFixEvaluation.parity.top5Differences -ne 0) {
    throw 'Post-fix control corpus must retain its tuned quality and parity evidence.'
}
if ([int]$postFixControlEvaluation.metrics.top1Count -lt 27 -or
    [int]$postFixControlEvaluation.metrics.top10Count -ne 30 -or
    [double]$postFixControlEvaluation.metrics.meanReciprocalRank -lt 0.95) {
    throw "Post-fix control regressed: top1=$($postFixControlEvaluation.metrics.top1Count)/30, top10=$($postFixControlEvaluation.metrics.top10Count)/30, MRR=$($postFixControlEvaluation.metrics.meanReciprocalRank)."
}
$postTuneControlCases = @($postTuneControlCorpus.cases)
$postTuneControlTargets = @($postTuneControlCases | ForEach-Object { [string]@($_.expectedPaths)[0] })
$postTuneAcceptedTargets = @($postTuneControlCases | ForEach-Object {
        $acceptedPathsProperty = $_.PSObject.Properties['acceptedPaths']
        if ($null -ne $acceptedPathsProperty) { @($acceptedPathsProperty.Value) }
    } | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
if ($postTuneControlCases.Count -ne 30 -or
    @($postTuneControlCases.id | Sort-Object -Unique).Count -ne 30 -or
    @($postTuneControlTargets | Sort-Object -Unique).Count -ne 30) {
    throw 'Second post-tuning control corpus must preserve 30 unique cases and targets.'
}
$reusedPostTuneControlTargets = @($postTuneControlTargets | Where-Object {
        $_ -in $promotedExpectedPaths -or
        $_ -in $retirementPrimaryTargets -or
        $_ -in $postFixControlTargets
    })
if ($reusedPostTuneControlTargets.Count -gt 0) {
    throw "Second post-tuning control corpus reused earlier targets: $($reusedPostTuneControlTargets -join ', ')."
}
$missingPostTuneControlTargets = @($postTuneControlTargets | Where-Object {
        -not (Test-Path -LiteralPath (Join-Path $repositoryRoot $_))
    })
$missingPostTuneAcceptedTargets = @($postTuneAcceptedTargets | Where-Object {
        -not (Test-Path -LiteralPath (Join-Path $repositoryRoot $_))
    })
if ($missingPostTuneControlTargets.Count -gt 0 -or $missingPostTuneAcceptedTargets.Count -gt 0) {
    throw "Second post-tuning control corpus targets are missing: $(@($missingPostTuneControlTargets + $missingPostTuneAcceptedTargets) -join ', ')."
}
if ([int]$postTuneControlCorpus.blindBaseline.node.top1Count -ne 18 -or
    [int]$postTuneControlCorpus.blindBaseline.node.top10Count -ne 28 -or
    [double]$postTuneControlCorpus.blindBaseline.node.meanReciprocalRank -ne 0.7467 -or
    [int]$postTuneControlCorpus.blindBaseline.parity.exactRankDifferences -ne 0 -or
    [int]$postTuneControlCorpus.blindBaseline.parity.top5Differences -ne 0) {
    throw 'Second post-tuning control corpus must retain its frozen blind baseline and parity evidence.'
}
if ([int]$postTuneControlCorpus.postFixEvaluation.node.top1Count -ne 26 -or
    [int]$postTuneControlCorpus.postFixEvaluation.node.top10Count -ne 30 -or
    [double]$postTuneControlCorpus.postFixEvaluation.node.meanReciprocalRank -ne 0.925 -or
    [int]$postTuneControlCorpus.postFixEvaluation.parity.exactRankDifferences -ne 0 -or
    [int]$postTuneControlCorpus.postFixEvaluation.parity.top5Differences -ne 0) {
    throw 'Second post-tuning control corpus must retain its post-fix quality and parity evidence.'
}
if ([int]$postTuneControlEvaluation.metrics.top1Count -lt 26 -or
    [int]$postTuneControlEvaluation.metrics.top10Count -ne 30 -or
    [double]$postTuneControlEvaluation.metrics.meanReciprocalRank -lt 0.925) {
    throw "Second post-tuning control regressed: top1=$($postTuneControlEvaluation.metrics.top1Count)/30, top10=$($postTuneControlEvaluation.metrics.top10Count)/30, MRR=$($postTuneControlEvaluation.metrics.meanReciprocalRank)."
}
$combinedCaseCount = [int]$primaryEvaluation.caseCount + [int]$challengeEvaluation.caseCount
$combinedTop10Count = [int]$primaryEvaluation.metrics.top10Count + [int]$challengeEvaluation.metrics.top10Count
if ($combinedCaseCount -lt 100) { throw 'Combined SQL context evaluation must contain at least 100 representative cases.' }
if ($combinedTop10Count -ne $combinedCaseCount) {
    throw "Combined SQL context evaluation must have no top-10 misses: top10=$combinedTop10Count/$combinedCaseCount."
}
$powerShellCase = @($primaryEvaluation.results | Where-Object id -eq 'api-compatibility-powershell')
if ($powerShellCase.Count -ne 1 -or -not $powerShellCase[0].top10) {
    throw 'PowerShell FTS coverage did not retrieve the API compatibility tool in the top 10.'
}
if ([double]$primaryEvaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$challengeEvaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$generalizationEvaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$validationEvaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probeEvaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probe2Evaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probe3Evaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probe4Evaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probe5Evaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probe6Evaluation.metrics.p95SqlDurationMs -lt 0 -or
    [double]$probe7Evaluation.metrics.p95SqlDurationMs -lt 0) {
    throw 'SQL context evaluation reported an invalid p95 duration.'
}

$strictCaseCount = [int](($allEvaluations.caseCount | Measure-Object -Sum).Sum)
$strictTop1Count = [int](($allEvaluations.metrics.top1Count | Measure-Object -Sum).Sum)
$strictTop10Count = [int](($allEvaluations.metrics.top10Count | Measure-Object -Sum).Sum)
if ($strictTop10Count -ne $strictCaseCount) {
    throw "Promoted SQL context evaluation requires every case in top-10: top10=$strictTop10Count/$strictCaseCount."
}
$probeCaseCount = [int](($probeEvaluation.caseCount, $probe2Evaluation.caseCount, $probe3Evaluation.caseCount, $probe4Evaluation.caseCount, $probe5Evaluation.caseCount, $probe6Evaluation.caseCount, $probe7Evaluation.caseCount | Measure-Object -Sum).Sum)
$probeTop1Count = [int](($probeEvaluation.metrics.top1Count, $probe2Evaluation.metrics.top1Count, $probe3Evaluation.metrics.top1Count, $probe4Evaluation.metrics.top1Count, $probe5Evaluation.metrics.top1Count, $probe6Evaluation.metrics.top1Count, $probe7Evaluation.metrics.top1Count | Measure-Object -Sum).Sum)
$runtimeParityArtifacts = Join-Path $repositoryRoot '.artifacts/llm-wiki/runtime-parity'
$runtimeProject = Join-Path $repositoryRoot 'FoodDiary.Development.Mcp/FoodDiary.Development.Mcp.csproj'
& dotnet build $runtimeProject --artifacts-path $runtimeParityArtifacts --nologo --verbosity quiet
if ($LASTEXITCODE -ne 0) { throw 'Unable to build the .NET context-search runtime parity evaluator.' }
$runtimePool = Invoke-LlmWikiCorpusEvaluation -RepositoryRoot $repositoryRoot `
    -CorpusPath @($retirementHoldoutCorpusPath, $maintenanceCorpus, $unseenCorpusPath, $conversationalCorpus) `
    -MaxConcurrency $RuntimeMaxConcurrency -EvaluatorPath (Join-Path $PSScriptRoot 'Measure-LlmWikiRuntimeContextEvaluation.ps1')
Write-Host "Evaluated $($runtimePool.CorpusCount) .NET parity corpora in $([Math]::Round($runtimePool.DurationSeconds, 2))s (peak workers $($runtimePool.PeakConcurrency))."
foreach ($timing in $runtimePool.CorpusTimings) {
    Write-Host "Runtime corpus timing: $($timing.corpus); cases=$($timing.caseCount); seconds=$($timing.durationSeconds)"
}
function Assert-CurrentRuntimeParity(
    [pscustomobject]$NodeEvaluation,
    [string]$CorpusPath,
    [string]$Label) {
    $resolvedCorpusPath = (Resolve-Path -LiteralPath $CorpusPath).Path
    if (-not $runtimePool.Evaluations.ContainsKey($resolvedCorpusPath)) { throw "Missing .NET corpus evaluation: $Label" }
    $runtimeEvaluation = $runtimePool.Evaluations[$resolvedCorpusPath] | ConvertFrom-Json
    if ([string]$runtimeEvaluation.reader -ne 'in-process-microsoft-data-sqlite') {
        throw "$Label .NET runtime evaluation failed."
    }
    $nodeResults = @($NodeEvaluation.results)
    $runtimeResults = @($runtimeEvaluation.results)
    $unavailable = @($runtimeResults | Where-Object { $_.ready -eq $false })
    if ($unavailable.Count -gt 0) {
        $reasons = @($unavailable.unavailableReason | Sort-Object -Unique)
        throw "$Label runtime context is unavailable for $($unavailable.Count) case(s): $($reasons -join ', '). This is not a ranking comparison. Finish source/index changes and rerun the evaluation on a stable working tree."
    }
    if ($nodeResults.Count -ne $runtimeResults.Count) {
        throw "$Label Node/.NET parity returned different case counts: node=$($nodeResults.Count), runtime=$($runtimeResults.Count)."
    }
    $differences = [Collections.Generic.List[string]]::new()
    for ($index = 0; $index -lt $nodeResults.Count; $index++) {
        $nodeResult = $nodeResults[$index]
        $runtimeResult = $runtimeResults[$index]
        $nodeTopFive = @($nodeResult.topCandidates | ForEach-Object { "$($_.path)|$($_.score)" })
        $runtimeTopFive = @($runtimeResult.topCandidates | ForEach-Object { "$($_.path)|$($_.score)" })
        if ([string]$nodeResult.id -ne [string]$runtimeResult.id -or
            $nodeResult.rank -ne $runtimeResult.rank -or
            ($nodeTopFive -join "`0") -cne ($runtimeTopFive -join "`0")) {
            $differences.Add("$($nodeResult.id): rank $($nodeResult.rank)/$($runtimeResult.rank), top $($nodeTopFive[0])/$($runtimeTopFive[0])")
        }
    }
    if ($differences.Count -gt 0) {
        throw "$Label current Node/.NET ranking parity failed for $($differences.Count)/$($nodeResults.Count) case(s): $(@($differences | Select-Object -First 10) -join '; ')."
    }
}
Assert-CurrentRuntimeParity $retirementHoldoutEvaluation $retirementHoldoutCorpusPath 'Independent holdout'
Assert-CurrentRuntimeParity $maintenanceEvaluation $maintenanceCorpus 'Maintenance regression'
Assert-CurrentRuntimeParity $unseenEvaluation $unseenCorpusPath 'Target-aware unseen corpus'
Assert-CurrentRuntimeParity $conversationalEvaluation $conversationalCorpus 'Conversational corpus'
Write-Host "LLM Wiki SQL context evaluation passed: promoted top1=$strictTop1Count/$strictCaseCount and top10=$strictTop10Count/$strictCaseCount; promotion top10=$combinedTop10Count/$combinedCaseCount; primary MRR=$($primaryEvaluation.metrics.meanReciprocalRank), p95=$($primaryEvaluation.metrics.p95SqlDurationMs)ms; challenge MRR=$($challengeEvaluation.metrics.meanReciprocalRank), p95=$($challengeEvaluation.metrics.p95SqlDurationMs)ms; generalization MRR=$($generalizationEvaluation.metrics.meanReciprocalRank), p95=$($generalizationEvaluation.metrics.p95SqlDurationMs)ms; validation MRR=$($validationEvaluation.metrics.meanReciprocalRank), p95=$($validationEvaluation.metrics.p95SqlDurationMs)ms; probes top1=$probeTop1Count/$probeCaseCount; probe5 baseline=22/40 and promoted=$($probe5Evaluation.metrics.top1Count)/$($probe5Evaluation.caseCount); probe6 baseline=9/30 and promoted=$($probe6Evaluation.metrics.top1Count)/$($probe6Evaluation.caseCount); probe7 corrected baseline=18/40 and promoted=$($probe7Evaluation.metrics.top1Count)/$($probe7Evaluation.caseCount); controls=$($postFixControlEvaluation.metrics.top1Count)/30 and $($postTuneControlEvaluation.metrics.top1Count)/30 top1, both 30/30 top10."
