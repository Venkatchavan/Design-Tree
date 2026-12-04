# Create employee records + logins for the Chennai/Hyderabad/Kolkata/Mumbai/Pune/Vijayawada lists.
# Run on the server (the machine that runs Docker), from this folder:
#   .\run-on-server.ps1                          # DRY RUN: writes nothing, prints the full plan
#   .\run-on-server.ps1 -Apply -Password "<pw>"  # creates the logins (pw: 8+ chars, used for NEW logins only)
# Rules: no usable email -> skipped; email already in the app -> skipped untouched; nothing existing is overwritten.
param(
  [switch]$Apply,
  [string]$Password,
  [string]$Repo = (Join-Path $HOME 'Desktop\Design-Tree')
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Repo

docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker first.' }
$running = docker ps --filter 'name=^designtree-api$' --filter 'status=running' --format '{{.Names}}'
if (-not $running) { throw 'designtree-api is not running. Start the stack first: docker compose up -d' }
if ($Apply -and ($null -eq $Password -or $Password.Length -lt 8)) { throw 'For -Apply pass -Password "<at least 8 characters>".' }

# Copy the new script + the lists into the running API container (nothing is rebuilt or restarted).
docker cp "$here\api\src\utils\branchRosterImport.js" designtree-api:/app/src/utils/branchRosterImport.js
docker cp "$here\api\src\scripts\import-branch-employees.js" designtree-api:/app/src/scripts/import-branch-employees.js
docker exec -u root designtree-api rm -rf /tmp/mailids
docker cp "$here\mailids" designtree-api:/tmp/mailids

$mode = @(if ($Apply) { '--apply' } else { '--dry-run'; '--verbose' })
$env:BRANCH_INITIAL_PASSWORD = $Password
try {
  docker compose exec -T -e BRANCH_INITIAL_PASSWORD api node src/scripts/import-branch-employees.js --dir /tmp/mailids @mode
  $code = $LASTEXITCODE
} finally {
  Remove-Item Env:\BRANCH_INITIAL_PASSWORD -ErrorAction SilentlyContinue
  if ($Apply) { docker exec -u root designtree-api rm -rf /tmp/mailids }   # remove the employee lists after a real run
}
exit $code
