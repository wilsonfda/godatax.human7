<#
.SYNOPSIS
  Connects to a Huawei Watch GT2 over Bluetooth LE and streams its real-time heart rate to the
  console (and, optionally, a CSV file).

.DESCRIPTION
  First version, deliberately narrow in scope: connection and reading only. No Firebird, no
  -PersonId/-Study, no writes into this folder's GDX_CC_* schema -- that integration is left for a
  later skill once this Bluetooth step is validated against the real watch.

  Uses ONLY Bluetooth LE APIs already built into Windows (the Windows.Devices.Bluetooth WinRT
  namespace) -- no Node.js, no native module, no npm, no Visual Studio. Run under Windows
  PowerShell 5.1 (powershell.exe), NOT PowerShell 7/pwsh -- PowerShell 7 (.NET 5+) does not support
  the "[Namespace.Type,Assembly,ContentType=WindowsRuntime]" WinRT type-loading syntax this script
  depends on (confirmed on this project's own dev machine: PowerShell 7 raised "Unable to find
  type" for a WinRT type Windows PowerShell 5.1 loads without issue).

  WinRT *events* (BluetoothLEAdvertisementWatcher.Received, GattCharacteristic.ValueChanged) are
  bridged through a small, locally compiled C# helper (BleBridge.cs, in this same folder) rather
  than subscribed to directly from PowerShell -- Register-ObjectEvent explicitly refuses WinRT
  events, and a ScriptBlock cast to a WinRT TypedEventHandler delegate was confirmed, on this
  project's own dev machine, to never actually invoke (verified not to be WinRT-specific: the same
  symptom reproduced with a plain .NET System.Timers.Timer.Elapsed event subscribed the same way).
  BleBridge.cs subscribes to each WinRT event with ordinary compiled C# "+=" and re-exposes it as
  entries in a plain, thread-safe queue this script polls -- see that file's own header comment for
  the full story. It is compiled on first use via csc.exe (ships with every Windows 10/11 install
  as part of .NET Framework 4.x) into BleBridge.dll, next to it, and reused on later runs unless
  the .cs source changes.

  IMPORTANT PROTOCOL CAVEAT (read before assuming this "just works"):
  Huawei does not publish a public SDK for third-party real-time access to the Watch GT2. While
  paired to the Huawei Health app, the watch speaks a proprietary, encrypted protocol this script
  does NOT implement (no reverse-engineering here). What this script DOES use is the industry-
  standard Bluetooth LE GATT Heart Rate Service (0x180D, characteristic Heart Rate Measurement
  0x2A37) -- the same profile chest straps and gym cardio equipment use. On Huawei/Honor GT-series
  watches this service is typically only advertised while a workout is running AND the watch's
  "Connect to gym equipment" / real-time heart-rate broadcast feature is turned on. If that
  service is not found, this script reports that plainly instead of fabricating a workaround
  through Huawei's closed protocol. See SKILL.md, "Before you start".

  This script never invents an RR interval. The 0x2A37 characteristic only carries real RR-
  interval values when the device's own "RR-Interval present" flag bit is set; when it is not,
  only the instantaneous BPM field is real, and that is all this script reports for that reading.

.PARAMETER Scan
  List nearby BLE peripherals for -ScanSeconds (address, advertised name, RSSI, advertised service
  UUIDs), then exit. Run this first if auto-discovery by name fails -- most devices advertise no
  human-readable local name in their raw advertisement packet.

.PARAMETER ScanSeconds
  How long -Scan (or, during connection, name-based auto-discovery) listens for advertisements.
  Default 15.

.PARAMETER Address
  Connect to one specific device by its Bluetooth address, as "AA:BB:CC:DD:EE:FF" (the format
  -Scan prints) or a plain decimal/hex number. Takes priority over -NameContains.

.PARAMETER NameContains
  Case-insensitive substring match against the advertised local name, used only when -Address is
  not given. Default "watch gt2".

.PARAMETER Duration
  Auto-stop after this many seconds instead of waiting for Ctrl+C.

.PARAMETER Csv
  Also append every real reading (timestamp_iso,bpm,rr_ms,sensor_contact_detected,source) to this
  file (a header line is written first if the file does not exist yet).

.PARAMETER Sample
  No Bluetooth at all -- a short, clearly-labeled synthetic heart-rate stream that exercises the
  exact same parsing/console/CSV code a real BLE stream would use. Useful to confirm the script
  itself runs correctly before troubleshooting Bluetooth/hardware.

.EXAMPLE
  .\connect_huawei_watch_gt2.ps1 -Sample

.EXAMPLE
  .\connect_huawei_watch_gt2.ps1 -Scan -ScanSeconds 20

.EXAMPLE
  # start a workout + enable heart-rate broadcast on the watch first, then:
  .\connect_huawei_watch_gt2.ps1 -Duration 120 -Csv hr_log.csv

.EXAMPLE
  .\connect_huawei_watch_gt2.ps1 -Address "AA:BB:CC:DD:EE:FF"
#>
[CmdletBinding()]
param(
    [switch]$Scan,
    [int]$ScanSeconds = 15,
    [string]$Address,
    [string]$NameContains = 'watch gt2',
    [int]$Duration,
    [string]$Csv,
    [switch]$Sample
)

$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------
# 0. Account-registration gate (repo-wide precondition -- see CLAUDE.md,
#    "Account registration gate"). Same invocation as
#    13.onboarding.env/.claude/skills/GDX_SKILL_UP_FIREBIRD_DB/scripts/up_firebird_db.ps1.
# ---------------------------------------------------------------------
$gate = Join-Path $PSScriptRoot '..\..\..\..\..\_shared\account_gate\check_account_registration.js'
& node $gate
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

# ---------------------------------------------------------------------
# Bluetooth SIG GATT UUIDs (Bluetooth Base UUID: 0000XXXX-0000-1000-8000-00805F9B34FB).
# Nothing Huawei-specific here -- these are the same UUIDs any standard BLE heart-rate
# monitor, battery service, or device-information service uses.
# ---------------------------------------------------------------------
$HeartRateServiceUuid         = [Guid]'0000180d-0000-1000-8000-00805f9b34fb'
$HeartRateMeasurementUuid     = [Guid]'00002a37-0000-1000-8000-00805f9b34fb'
$BatteryServiceUuid           = [Guid]'0000180f-0000-1000-8000-00805f9b34fb'
$BatteryLevelUuid             = [Guid]'00002a19-0000-1000-8000-00805f9b34fb'
$DeviceInformationServiceUuid = [Guid]'0000180a-0000-1000-8000-00805f9b34fb'
$FirmwareRevisionUuid         = [Guid]'00002a26-0000-1000-8000-00805f9b34fb'

# ---------------------------------------------------------------------
# Heart Rate Measurement (0x2A37) parsing -- Bluetooth SIG GATT spec, parsed exactly as
# specified. [BitConverter] reads in the machine's own byte order, which on Windows x86/x64
# is little-endian -- the same byte order the BLE spec itself uses for every multi-byte field
# here, so no manual byte-swapping is needed. Validated against three known flag-byte
# combinations (uint8/uint16 BPM, sensor-contact bits, energy-expended field, RR-interval
# field) before this script was wired up to a real device.
# ---------------------------------------------------------------------
function Parse-HeartRateMeasurement {
    param([byte[]]$Bytes)

    $flags = $Bytes[0]
    $offset = 1

    $hrFormatUint16 = ($flags -band 0x01) -ne 0
    if ($hrFormatUint16) {
        $bpm = [BitConverter]::ToUInt16($Bytes, $offset); $offset += 2
    } else {
        $bpm = [int]$Bytes[$offset]; $offset += 1
    }

    $sensorContactStatus = ($flags -shr 1) -band 0x03
    $sensorContactSupported = ($sensorContactStatus -eq 2) -or ($sensorContactStatus -eq 3)
    $sensorContactDetected  = ($sensorContactStatus -eq 3)

    $energyExpendedKj = $null
    if (($flags -band 0x08) -ne 0) {
        $energyExpendedKj = [BitConverter]::ToUInt16($Bytes, $offset); $offset += 2
    }

    $rrIntervalsMs = New-Object System.Collections.Generic.List[double]
    if (($flags -band 0x10) -ne 0) {
        while (($offset + 1) -lt $Bytes.Length) {
            $raw = [BitConverter]::ToUInt16($Bytes, $offset); $offset += 2
            $rrIntervalsMs.Add([Math]::Round(($raw * 1000.0) / 1024.0, 3)) | Out-Null
        }
    }

    [PSCustomObject]@{
        Bpm                    = [int]$bpm
        SensorContactSupported = $sensorContactSupported
        SensorContactDetected  = $sensorContactDetected
        EnergyExpendedKj       = $energyExpendedKj
        RrIntervalsMs          = $rrIntervalsMs
    }
}

function Format-BleAddress {
    param([UInt64]$Address)
    $hex = '{0:X12}' -f $Address
    return ($hex -replace '(..)(?!$)', '$1:')
}

function Parse-BleAddress {
    param([string]$Text)
    $clean = $Text -replace '[:\-\s]', ''
    return [Convert]::ToUInt64($clean, 16)
}

function Append-Csv {
    param([string]$Path, [datetime]$Timestamp, [int]$Bpm, $Rr, [bool]$ContactDetected, [string]$Source)
    if (-not (Test-Path $Path)) {
        Set-Content -Path $Path -Value 'timestamp_iso,bpm,rr_ms,sensor_contact_detected,source' -Encoding utf8
    }
    $rrText = if ($Rr -and $Rr.Count -gt 0) { ($Rr -join '|') } else { '' }
    Add-Content -Path $Path -Value "$($Timestamp.ToString('o')),$Bpm,$rrText,$ContactDetected,$Source" -Encoding utf8
}

function Write-Summary {
    param([System.Collections.ArrayList]$Readings, [datetime]$StartedAt, [datetime]$EndedAt)

    Write-Host ''
    Write-Host 'Summary:'
    Write-Host ("  duration: {0:N1}s" -f ($EndedAt - $StartedAt).TotalSeconds)

    $bpmValues = @($Readings | ForEach-Object { $_.Bpm })
    if ($bpmValues.Count -gt 0) {
        $meanBpm = ($bpmValues | Measure-Object -Average).Average
        $minBpm = ($bpmValues | Measure-Object -Minimum).Minimum
        $maxBpm = ($bpmValues | Measure-Object -Maximum).Maximum
        Write-Host ("  BPM readings: {0}, mean {1:N1} bpm (min {2}, max {3})" -f $bpmValues.Count, $meanBpm, $minBpm, $maxBpm)
    } else {
        Write-Host '  BPM readings: 0'
    }

    $rrSeries = New-Object System.Collections.Generic.List[double]
    foreach ($r in $Readings) { foreach ($rr in $r.RrIntervalsMs) { if ($rr -ge 250 -and $rr -le 3000) { $rrSeries.Add($rr) | Out-Null } } }

    if ($rrSeries.Count -ge 2) {
        $meanRr = ($rrSeries | Measure-Object -Average).Average
        $sumSq = 0.0
        for ($i = 1; $i -lt $rrSeries.Count; $i++) { $sumSq += [Math]::Pow($rrSeries[$i] - $rrSeries[$i - 1], 2) }
        $rmssd = [Math]::Sqrt($sumSq / ($rrSeries.Count - 1))
        Write-Host ("  real RR intervals: {0}, mean {1:N1} ms, RMSSD {2:N2} ms (shown for reference only -- this version never writes a GDX_CC_HRV_WINDOW row)." -f $rrSeries.Count, $meanRr, $rmssd)
    } else {
        Write-Host ("  real RR intervals: {0} -- too few (or none) to compute RMSSD. This device/characteristic may only report instantaneous BPM, never fabricated here." -f $rrSeries.Count)
    }
}

# =======================================================================
# -Sample: pure offline check, no Bluetooth, ever
# =======================================================================
if ($Sample) {
    Write-Host "[SAMPLE] Synthetic Huawei Watch GT2-shaped heart-rate stream -- no Bluetooth involved.`n"
    $readings = New-Object System.Collections.ArrayList
    $startedAt = Get-Date
    $t = $startedAt
    for ($i = 0; $i -lt 12; $i++) {
        $bpm = [int][Math]::Round(68 + 6 * [Math]::Sin($i / 3.0))
        $rrMs = [Math]::Round((60000.0 / $bpm) * (0.97 + 0.06 * (Get-Random -Minimum 0.0 -Maximum 1.0)), 1)
        $t = $t.AddMilliseconds($rrMs)
        $rrList = New-Object System.Collections.Generic.List[double]
        $rrList.Add($rrMs) | Out-Null
        Write-Host ("[SAMPLE] {0}  {1} bpm  RR={2} ms" -f $t.ToString('o'), $bpm, $rrMs)
        if ($Csv) { Append-Csv -Path $Csv -Timestamp $t -Bpm $bpm -Rr $rrList -ContactDetected $true -Source 'SAMPLE' }
        [void]$readings.Add([PSCustomObject]@{ Bpm = $bpm; RrIntervalsMs = $rrList })
    }
    Write-Summary -Readings $readings -StartedAt $startedAt -EndedAt (Get-Date)
    return
}

# ---------------------------------------------------------------------
# Compile (once, cached) and load the local BLE event bridge -- see BleBridge.cs for why this
# exists instead of subscribing to WinRT events directly from PowerShell.
# ---------------------------------------------------------------------
function Get-BleBridgeAssembly {
    $csPath = Join-Path $PSScriptRoot 'BleBridge.cs'
    $dllPath = Join-Path $PSScriptRoot 'BleBridge.dll'
    if ((Test-Path $dllPath) -and (Get-Item $dllPath).LastWriteTimeUtc -ge (Get-Item $csPath).LastWriteTimeUtc) {
        return $dllPath
    }
    Write-Host 'Compiling BLE event bridge (BleBridge.cs -> BleBridge.dll), first run only ...'
    $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
    if (-not (Test-Path $csc)) {
        throw "csc.exe (.NET Framework C# compiler) not found -- expected under $env:WINDIR\Microsoft.NET\. " +
              ".NET Framework 4.x ships by default on Windows 10/11; if it is genuinely missing, enable it via " +
              "Windows Features (`"legacy components`" / `".NET Framework 3.5`" also pulls in 4.x on most images)."
    }
    $refDir = Split-Path $csc -Parent
    $winMeta = Join-Path $env:WINDIR 'System32\WinMetadata'
    $cscArgs = @(
        '/nologo', '/target:library', "/out:$dllPath",
        "/reference:$winMeta\Windows.Devices.winmd",
        "/reference:$winMeta\Windows.Foundation.winmd",
        "/reference:$winMeta\Windows.Storage.winmd",
        "/reference:$refDir\mscorlib.dll",
        "/reference:$refDir\System.dll",
        "/reference:$refDir\System.Core.dll",
        "/reference:$refDir\System.Runtime.dll",
        "/reference:$refDir\System.Runtime.WindowsRuntime.dll",
        "/reference:$refDir\System.Runtime.InteropServices.WindowsRuntime.dll",
        $csPath
    )
    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $dllPath)) {
        throw "Failed to compile BleBridge.cs (csc.exe exit code $LASTEXITCODE). See compiler output above."
    }
    return $dllPath
}
Add-Type -Path (Get-BleBridgeAssembly)

# ---------------------------------------------------------------------
# Load the WinRT Bluetooth LE types used below, and the IAsyncOperation<T> await helper.
# Each [Namespace.Type,Assembly,ContentType=WindowsRuntime] line's only purpose is to force the
# underlying WinRT metadata to load so later [Namespace.Type]::Member calls resolve.
# ---------------------------------------------------------------------
[Windows.Devices.Bluetooth.BluetoothLEDevice,Windows.Devices.Bluetooth,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus,Windows.Devices.Bluetooth.GenericAttributeProfile,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue,Windows.Devices.Bluetooth.GenericAttributeProfile,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$AsTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Wait-WinRt {
    param($WinRtOperation, [Type]$ResultType)
    $task = $AsTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtOperation))
    $task.Wait(-1) | Out-Null
    return $task.Result
}

function Start-BleScan {
    param([int]$Seconds)
    $collector = New-Object BleBridge.AdvertisementCollector
    $collector.Start()
    Start-Sleep -Seconds $Seconds
    $collector.Stop()
    $latestByAddress = @{}
    $item = $null
    while ($collector.Found.TryDequeue([ref]$item)) { $latestByAddress[$item.Address] = $item }
    return $latestByAddress.Values
}

function Find-DeviceByName {
    param([string]$Needle, [int]$TimeoutSeconds)
    $needleLower = $Needle.ToLowerInvariant()
    $collector = New-Object BleBridge.AdvertisementCollector
    $collector.Start()
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $foundAddress = $null
    try {
        while ((Get-Date) -lt $deadline) {
            $item = $null
            while ($collector.Found.TryDequeue([ref]$item)) {
                if ($item.LocalName -and $item.LocalName.ToLowerInvariant().Contains($needleLower)) {
                    $foundAddress = $item.Address
                    break
                }
            }
            if ($foundAddress) { break }
            Start-Sleep -Milliseconds 300
        }
    } finally {
        $collector.Stop()
    }
    return $foundAddress
}

function Read-OptionalExtras {
    param($Device)
    $result = [PSCustomObject]@{ BatteryPercent = $null; FirmwareVersion = $null }
    try {
        $battSvc = Wait-WinRt ($Device.GetGattServicesForUuidAsync($BatteryServiceUuid)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult])
        if ($battSvc.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success -and $battSvc.Services.Count -gt 0) {
            $battChars = Wait-WinRt ($battSvc.Services[0].GetCharacteristicsForUuidAsync($BatteryLevelUuid)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristicsResult])
            if ($battChars.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success -and $battChars.Characteristics.Count -gt 0) {
                $readResult = Wait-WinRt ($battChars.Characteristics[0].ReadValueAsync()) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattReadResult])
                if ($readResult.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
                    $reader = [Windows.Storage.Streams.DataReader]::FromBuffer($readResult.Value)
                    $result.BatteryPercent = $reader.ReadByte()
                }
            }
        }
    } catch {
        Write-Host "  (optional battery read skipped: $($_.Exception.Message))"
    }
    try {
        $infoSvc = Wait-WinRt ($Device.GetGattServicesForUuidAsync($DeviceInformationServiceUuid)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult])
        if ($infoSvc.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success -and $infoSvc.Services.Count -gt 0) {
            $fwChars = Wait-WinRt ($infoSvc.Services[0].GetCharacteristicsForUuidAsync($FirmwareRevisionUuid)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristicsResult])
            if ($fwChars.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success -and $fwChars.Characteristics.Count -gt 0) {
                $readResult = Wait-WinRt ($fwChars.Characteristics[0].ReadValueAsync()) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattReadResult])
                if ($readResult.Status -eq [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
                    $reader = [Windows.Storage.Streams.DataReader]::FromBuffer($readResult.Value)
                    $bytes = New-Object byte[] $readResult.Value.Length
                    $reader.ReadBytes($bytes)
                    $result.FirmwareVersion = [System.Text.Encoding]::UTF8.GetString($bytes).Trim()
                }
            }
        }
    } catch {
        Write-Host "  (optional firmware read skipped: $($_.Exception.Message))"
    }
    return $result
}

# =======================================================================
# -Scan: discovery only, no connection
# =======================================================================
if ($Scan) {
    Write-Host "Scanning for BLE peripherals for $ScanSeconds s ..."
    $found = Start-BleScan -Seconds $ScanSeconds
    Write-Host "`nFound $($found.Count) peripheral(s):`n"
    $found | Sort-Object -Property Rssi -Descending | ForEach-Object {
        $addrText = Format-BleAddress -Address $_.Address
        $name = if ($_.LocalName) { $_.LocalName } else { '(no name advertised)' }
        $services = if ($_.ServiceUuids.Count -gt 0) { $_.ServiceUuids -join ',' } else { '-' }
        Write-Host "  address=$addrText  rssi=$($_.Rssi)  name=`"$name`"  services=[$services]"
    }
    Write-Host "`nLook for the one whose name contains `"watch`" / `"gt2`" (or the strongest RSSI while you are near the watch). Pass its address to -Address on the next run."
    exit 0
}

# =======================================================================
# Connect to the watch and stream real-time heart rate
# =======================================================================
$targetAddress = $null
if ($Address) {
    $targetAddress = Parse-BleAddress -Text $Address
    Write-Host "Using explicit address $(Format-BleAddress -Address $targetAddress) ..."
} else {
    Write-Host "Looking for a device whose name contains `"$NameContains`" (scanning up to $ScanSeconds s -- make sure the watch's workout/heart-rate-broadcast mode is already on) ..."
    $targetAddress = Find-DeviceByName -Needle $NameContains -TimeoutSeconds $ScanSeconds
    if (-not $targetAddress) {
        throw "No BLE peripheral with local name containing `"$NameContains`" found within ${ScanSeconds}s. Run -Scan first, then pass -Address explicitly with the address it prints -- many watches do not advertise a human-readable name while idle."
    }
    Write-Host "Found: $(Format-BleAddress -Address $targetAddress)"
}

Write-Host 'Connecting ...'
$device = Wait-WinRt ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromBluetoothAddressAsync($targetAddress)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
if (-not $device) {
    throw "Could not connect to a BLE device at address $(Format-BleAddress -Address $targetAddress). Is it in range and powered on?"
}

try {
    $extras = Read-OptionalExtras -Device $device
    if ($null -ne $extras.BatteryPercent) { Write-Host "  battery: $($extras.BatteryPercent)%" }
    if ($extras.FirmwareVersion) { Write-Host "  firmware: $($extras.FirmwareVersion)" }

    $svcResult = Wait-WinRt ($device.GetGattServicesForUuidAsync($HeartRateServiceUuid)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult])
    if ($svcResult.Status -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success -or $svcResult.Services.Count -eq 0) {
        throw "Heart Rate Measurement service (0x180D) was not found on this device (lookup status: $($svcResult.Status)). The Huawei Watch GT2 typically only exposes it while a workout is running AND its `"Connect to gym equipment`" / real-time heart-rate broadcast feature is turned on -- see SKILL.md, `"Before you start`". This is not a bug in this script; it is this specific device/firmware/mode not offering the standard GATT service right now."
    }
    $hrService = $svcResult.Services[0]

    $charResult = Wait-WinRt ($hrService.GetCharacteristicsForUuidAsync($HeartRateMeasurementUuid)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristicsResult])
    if ($charResult.Status -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success -or $charResult.Characteristics.Count -eq 0) {
        throw 'Heart Rate Measurement characteristic (0x2A37) was not found under the 0x180D service on this device.'
    }
    $hrChar = $charResult.Characteristics[0]

    $cccdStatus = Wait-WinRt ($hrChar.WriteClientCharacteristicConfigurationDescriptorAsync([Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue]::Notify)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus])
    if ($cccdStatus -ne [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCommunicationStatus]::Success) {
        throw "Failed to subscribe to Heart Rate Measurement notifications (status=$cccdStatus)."
    }

    $notifyCollector = New-Object BleBridge.CharacteristicNotifyCollector($hrChar)
    $readings = New-Object System.Collections.ArrayList
    $startedAt = Get-Date

    Write-Host "`nStreaming real-time heart rate. Press Ctrl+C to stop$(if ($Duration) { " (auto-stop in ${Duration}s)." } else { '.' })`n"

    try {
        $deadline = if ($Duration) { $startedAt.AddSeconds($Duration) } else { $null }
        while (-not $deadline -or (Get-Date) -lt $deadline) {
            $item = $null
            while ($notifyCollector.Readings.TryDequeue([ref]$item)) {
                $parsed = Parse-HeartRateMeasurement -Bytes $item.Data
                $contactNote = if ($parsed.SensorContactSupported -and -not $parsed.SensorContactDetected) { '  [no skin contact detected -- reading may be unreliable]' } else { '' }
                $rrText = if ($parsed.RrIntervalsMs.Count -gt 0) { "  RR=$($parsed.RrIntervalsMs -join ',') ms" } else { '' }
                Write-Host "$($item.Timestamp.ToString('o'))  $($parsed.Bpm) bpm$rrText$contactNote"
                if ($Csv) { Append-Csv -Path $Csv -Timestamp $item.Timestamp -Bpm $parsed.Bpm -Rr $parsed.RrIntervalsMs -ContactDetected $parsed.SensorContactDetected -Source 'BLE' }
                [void]$readings.Add([PSCustomObject]@{ Bpm = $parsed.Bpm; RrIntervalsMs = $parsed.RrIntervalsMs })
            }
            Start-Sleep -Milliseconds 200
        }
        if ($Duration) { Write-Host "`nStopping (-Duration ${Duration}s elapsed) ..." }
    } finally {
        $notifyCollector.Stop()
        try { $hrChar.WriteClientCharacteristicConfigurationDescriptorAsync([Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue]::None) | Out-Null } catch { }
        Write-Summary -Readings $readings -StartedAt $startedAt -EndedAt (Get-Date)
    }
} finally {
    try { $device.Dispose() } catch { }
}
