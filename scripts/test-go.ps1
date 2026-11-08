# Run from any working directory; remaining arguments are forwarded to go test.
# Examples:
#   ./scripts/test-go.ps1 ./internal/app -run '^TestPatientFile' -count=1
#   ./scripts/test-go.ps1 ./...
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$taskRepository = Split-Path -Parent $PSScriptRoot
$taskTempDirectory = Join-Path $taskRepository '.local/go-test-temp'
[void][IO.Directory]::CreateDirectory($taskTempDirectory)
$taskTestArguments = @($args)
if ($taskTestArguments.Count -eq 0) {
    $taskTestArguments = @('./...')
}

# Sandbox-owned Windows temp folders can reject atomic file renames. Keep test
# fixtures and Go scratch files in the writable workspace, with each Go test
# still owning and cleaning up its separate t.TempDir().
$taskPreviousTemp = [Environment]::GetEnvironmentVariable('TEMP', 'Process')
$taskPreviousTmp = [Environment]::GetEnvironmentVariable('TMP', 'Process')
$taskExitCode = 1
Push-Location -LiteralPath $taskRepository
try {
    $env:TEMP = $taskTempDirectory
    $env:TMP = $taskTempDirectory
    & go test @taskTestArguments
    $taskExitCode = $LASTEXITCODE
} finally {
    [Environment]::SetEnvironmentVariable('TEMP', $taskPreviousTemp, 'Process')
    [Environment]::SetEnvironmentVariable('TMP', $taskPreviousTmp, 'Process')
    Pop-Location
}
exit $taskExitCode
