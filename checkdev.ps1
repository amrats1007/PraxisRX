$r = Invoke-WebRequest -Uri "http://127.0.0.1:5173/src/growth-score.tsx" -UseBasicParsing -TimeoutSec 20
$c = $r.Content
Write-Output "LEN: $($c.Length)"
Write-Output ("has fileDate import: " + $c.Contains('patient-file-date'))
Write-Output ("uses date(: " + $c.Contains('date(point.measuredAt'))
Write-Output ("uses fileDate(: " + $c.Contains('fileDate(point.measuredAt'))
$idx = $c.IndexOf("measuredAt")
Write-Output "---- context ----"
Write-Output $c.Substring([Math]::Max(0,$idx-400), 700)
