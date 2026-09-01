# bump-submodule.ps1
# Bump a tcp_aum submodule pointer to the latest upstream main and commit it.
#
# Usage:
#   powershell -File scripts/bump-submodule.ps1 -Submodule laptop1 -Message "chore: bump laptop1"
#
# Safety: refuses to run if the parent working tree is dirty.

param(
    [Parameter(Mandatory = $true)]
    [string]$Submodule,

    [Parameter(Mandatory = $true)]
    [string]$Message
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $Submodule)) {
    Write-Error "Submodule path '$Submodule' does not exist."
    exit 1
}

# 1. Parent must be clean before bumping.
$dirty = git status --short
if ($LASTEXITCODE -ne 0) { Write-Error "git status failed."; exit 1 }
if ($dirty) {
    Write-Error "Parent working tree is dirty. Commit or stash changes first."
    exit 1
}

# 2. Update the submodule to the latest upstream main.
Push-Location $Submodule
git checkout main
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "checkout main failed."; exit 1 }
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "pull failed."; exit 1 }
$sha = git rev-parse HEAD
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error "rev-parse failed."; exit 1 }
Pop-Location

# 3. Record the new pointer in the parent.
git add $Submodule
git commit -m "$Message ($sha)"

Write-Host "Bumped $Submodule to $sha"
