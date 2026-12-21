# Streams the current Windows media session (Spotify, Apple Music, ...) as JSON lines.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  $t.Result
}
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$propType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]
$mgr = Await ($mgrType::RequestAsync()) $mgrType
$epoch = [DateTimeOffset]::new(1970,1,1,0,0,0,[TimeSpan]::Zero)
while ($true) {
  try {
    $s = $mgr.GetCurrentSession()
    if ($null -eq $s) { Write-Output '{"none":true}' }
    else {
      $p = Await ($s.TryGetMediaPropertiesAsync()) $propType
      $tl = $s.GetTimelineProperties()
      $pb = $s.GetPlaybackInfo()
      $o = [ordered]@{
        app      = $s.SourceAppUserModelId
        title    = $p.Title
        artist   = $p.Artist
        album    = $p.AlbumTitle
        playing  = ($pb.PlaybackStatus.ToString() -eq 'Playing')
        posMs    = [int64]$tl.Position.TotalMilliseconds
        endMs    = [int64]$tl.EndTime.TotalMilliseconds
        updated  = [int64]($tl.LastUpdatedTime.ToUniversalTime() - $epoch).TotalMilliseconds
      }
      Write-Output ($o | ConvertTo-Json -Compress)
    }
  } catch { Write-Output ('{"error":' + (ConvertTo-Json "$_") + '}') }
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 400
}
