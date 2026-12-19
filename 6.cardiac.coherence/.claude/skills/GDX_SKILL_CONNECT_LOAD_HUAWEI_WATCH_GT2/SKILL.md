---
name: GDX_SKILL_CONNECT_LOAD_HUAWEI_WATCH_GT2
description: Connects to a Huawei Watch GT2 over Bluetooth LE, using only the Windows.Devices.Bluetooth WinRT APIs already built into Windows (no Node.js, no npm, no Visual Studio), via the standard GATT Heart Rate Service (0x180D, characteristic 0x2A37). Streams real-time heart rate (BPM, and real RR intervals when the device reports them) to the console and, optionally, a CSV file. First version, deliberately scoped: connection and reading only -- no Firebird, no study/person binding (that comes in a later skill once this connection step is validated against the real watch). Use when the user asks to connect to, pair with, scan for, or read live/real-time heart rate from a Huawei Watch GT2 (or test that connection).
---

# GDX_SKILL_CONNECT_LOAD_HUAWEI_WATCH_GT2

Connects to a **Huawei Watch GT2** over **Bluetooth LE** and reads its **heart rate in real
time**. This first version does exactly that and nothing else: no Firebird connection, no
`-PersonId`/`-Study` parameters, no writes into this folder's `GDX_CC_*` schema. That integration
is a deliberate next step, once the Bluetooth connection itself is confirmed working against the
real watch.

## Why PowerShell + WinRT, and why there is a small compiled C# file in this folder

An earlier version of this skill used Node.js + `@abandonware/noble`. On this project's own dev
machine it hit a real, confirmed blocker: `noble` ships a native N-API addon with no prebuilt
binary for the installed Node.js release, and compiling from source needed a Visual Studio C++
workload that was not installed (and installing it is a heavyweight, machine-wide change).

**This version uses only `Windows.Devices.Bluetooth` -- the Bluetooth LE Windows Runtime (WinRT)
API already built into Windows 10/11 -- called directly from PowerShell.** No Node.js, no npm
install, no native module, no Visual Studio. Getting there took two more real, confirmed findings
on this same dev machine, both worth knowing before touching this script:

1. **Run under Windows PowerShell 5.1 (`powershell.exe`), not PowerShell 7 (`pwsh`).** PowerShell
   7 (.NET 5+) raised `Unable to find type` for a WinRT type that Windows PowerShell 5.1 (.NET
   Framework) loads without issue via `[Namespace.Type,Assembly,ContentType=WindowsRuntime]` --
   that automatic WinRT projection is a .NET Framework-era CLR feature .NET 5+ does not carry
   forward the same way.
2. **WinRT *events* cannot be subscribed to directly from PowerShell on this machine.**
   `Register-ObjectEvent` explicitly refuses WinRT events ("Windows PowerShell cannot subscribe to
   Windows RT events"). The alternative -- casting a ScriptBlock to a WinRT `TypedEventHandler`
   delegate and calling `add_EventName(...)` directly -- was confirmed to silently never invoke
   the scriptblock when the callback actually arrives (verified **not** to be WinRT-specific: the
   identical symptom reproduced with a plain .NET `System.Timers.Timer.Elapsed` event subscribed
   the exact same way). `Register-ObjectEvent` itself works fine for that same plain .NET event --
   so the underlying event-queuing mechanism is sound; only WinRT's own event type is refused.

   The fix, validated live against 11 real nearby Bluetooth LE peripherals during development:
   **`BleBridge.cs`** (this folder) is a small C# class, compiled on first run via `csc.exe` (ships
   with every Windows 10/11 install as part of .NET Framework 4.x -- no extra install), that
   subscribes to each WinRT event with ordinary compiled `+=` syntax and re-exposes every event as
   an entry in a plain, thread-safe `ConcurrentQueue<T>`. The PowerShell script never subscribes to
   a WinRT event itself -- it only polls that queue (`TryDequeue`) from its own loop. `BleBridge.cs`
   is compiled to `BleBridge.dll` next to it on first use and reused on later runs (recompiled
   automatically if the `.cs` source changes); only the `.cs` source is meant to be committed, the
   compiled `.dll` is a local, regenerable build artifact.

## Before you start -- the protocol reality

Huawei does not publish a public SDK for third-party real-time access to the Watch GT2. While
paired to the Huawei Health app, the watch speaks a **proprietary, encrypted protocol** this skill
does **not** implement (no reverse-engineering here, consistent with this repo's dual-use/ethics
posture).

What this skill *does* use is the **industry-standard Bluetooth LE GATT Heart Rate Service**
(`0x180D`, characteristic **Heart Rate Measurement** `0x2A37`) -- the same profile chest straps and
gym cardio equipment use. On Huawei/Honor GT-series watches this service is, in practice, usually
only **advertised while a workout is running AND the watch's "Connect to gym equipment" / real-time
heart-rate broadcast feature is turned on** (Huawei Health app, device settings -- or directly on
the watch, depending on firmware). Outside of that mode it is normally reserved for the encrypted
Huawei Health pairing and this skill will not see it.

**So, on the watch, before running this skill:** start a workout (any type) and enable its
heart-rate broadcast / "connect to gym equipment" option. If your GT2's firmware does not offer
that option at all, this skill cannot read it -- it will say so plainly (`Heart Rate Measurement
service ... was not found`) rather than fabricating a workaround through Huawei's closed protocol.

## What it does

1. Scans for nearby Bluetooth LE advertisements (`-Scan`) so you can find the watch's address, or
   auto-discovers it by advertised local name (`-NameContains`, default `"watch gt2"`). Validated
   live: a 15-second `-Scan` found 11 real nearby BLE peripherals (addresses, RSSI, advertised
   service UUIDs) on the first development machine.
2. Connects via `[Windows.Devices.Bluetooth.BluetoothLEDevice]::FromBluetoothAddressAsync(...)`,
   then opportunistically reads **battery level** (`0x180F`/`0x2A19`) and **firmware revision**
   (`0x180A`/`0x2A26`) if the device exposes them (best-effort -- never required).
3. Subscribes to the **Heart Rate Measurement** characteristic's notifications (via `BleBridge.cs`,
   see above) and prints every real one: timestamp, instantaneous BPM, and real RR-interval
   value(s) **only when the device's own "RR-Interval present" flag is set** -- this skill never
   derives a synthetic RR from notification timing, which would misrepresent BLE polling/
   notification jitter as a real inter-beat interval.
4. On `Ctrl+C` (or `-Duration <seconds>` elapsing), unsubscribes, disconnects, and prints a
   console-only summary (reading count, mean/min/max BPM, and RMSSD if at least 2 real RR
   intervals were received).

## What it will never do

- **Never implements Huawei's proprietary encrypted protocol.** Only the standard BLE GATT Heart
  Rate Service is used.
- **Never fabricates an RR interval.** A reading with no real RR-Interval field in that
  notification stays BPM-only; RMSSD is only computed when real RR data was actually received.
- **Never writes to Firebird, and never asks for a study or a person.** `GDX_CC_PERSON`,
  `GDX_CC_DEVICE`, `GDX_CC_SESSION`, `GDX_CC_RR_INTERVAL`, `GDX_CC_HRV_WINDOW` (this folder's
  `gdx_coerencia_cardiaca_fb25_ddl.sql`) are entirely out of scope for this version.
- **Never pairs/bonds destructively or changes any setting on the watch.** Read-only GATT
  subscription; the CCCD is written back to `None` (unsubscribed) on exit, best-effort.

## Running it

Before doing any real work, this skill checks that the logged-in Claude account's email is
registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and
`GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) -- not registered tells you to register at the GoDataX.Com
portal, and `godatax.com` unreachable stops with a no-connection error. This is done by
shelling out to `node _shared/account_gate/check_account_registration.js` (the same pattern
`13.onboarding.env/.claude/skills/GDX_SKILL_UP_FIREBIRD_DB/scripts/up_firebird_db.ps1` already
uses for a PowerShell entry script in this repo -- that module is Node-only by design, see its own
header comment). This needs no environment variables, only internet access and a `node` on `PATH` for that
one check -- **no skill-specific `.env` is needed here**, since this version never connects to the
`GDX_HUMAN_FB_*` database at all.

```powershell
cd 6.cardiac.coherence\.claude\skills\GDX_SKILL_CONNECT_LOAD_HUAWEI_WATCH_GT2\scripts

powershell -ExecutionPolicy Bypass -File .\connect_huawei_watch_gt2.ps1 -Sample      # sanity check: synthetic HR stream, no Bluetooth

powershell -ExecutionPolicy Bypass -File .\connect_huawei_watch_gt2.ps1 -Scan        # list nearby BLE peripherals (find the watch's address) -- compiles BleBridge.dll on first run

# start a workout + enable heart-rate broadcast on the watch first (see above), then:
powershell -ExecutionPolicy Bypass -File .\connect_huawei_watch_gt2.ps1                                   # auto-discover by name, stream until Ctrl+C
powershell -ExecutionPolicy Bypass -File .\connect_huawei_watch_gt2.ps1 -Address "AA:BB:CC:DD:EE:FF"       # connect to a specific device
powershell -ExecutionPolicy Bypass -File .\connect_huawei_watch_gt2.ps1 -Duration 120 -Csv hr_log.csv      # stop after 2 minutes, also log to CSV
```

Use `powershell.exe` (Windows PowerShell 5.1), **not** `pwsh` (PowerShell 7) -- see "Why PowerShell
+ WinRT" above. `-ExecutionPolicy Bypass` only affects this one process (same convention
`13.onboarding.env/OnBoard_GDXH7ph.bat` already uses to run its own `.ps1`) -- it does not change
the machine's default PowerShell execution policy.

Parameters (PowerShell-native, single dash, matching this repo's other `.ps1` skill):

- `-Scan` / `-ScanSeconds <n>` (default `15`) -- list nearby BLE peripherals (address, RSSI,
  advertised name, advertised service UUIDs) and exit. Run this first if auto-discovery by name
  fails -- most devices advertise no human-readable local name in their raw advertisement packet.
- `-Address <text>` -- connect to a specific device by the address `-Scan` printed
  (`AA:BB:CC:DD:EE:FF`, or a plain decimal/hex number).
- `-NameContains <text>` (default `"watch gt2"`) -- case-insensitive substring match against the
  advertised local name, used only when `-Address` is not given.
- `-Duration <seconds>` -- auto-stop after this many seconds instead of waiting for `Ctrl+C`.
- `-Csv <path>` -- also append every real reading
  (`timestamp_iso,bpm,rr_ms,sensor_contact_detected,source`) to this file (created with a header
  if it does not exist yet).
- `-Sample` -- no Bluetooth at all: a short, clearly-labeled synthetic heart-rate stream that
  exercises the exact same parsing/console/CSV code a real BLE stream would use. Useful to confirm
  the script itself runs correctly before troubleshooting Bluetooth/hardware.

## Known constraints

- **Windows only.** `Windows.Devices.Bluetooth` is a Windows Runtime API -- this script does not
  run on macOS/Linux.
- **Windows PowerShell 5.1, not PowerShell 7.** See "Why PowerShell + WinRT" above -- this is a
  confirmed, not theoretical, incompatibility.
- **First run compiles `BleBridge.dll` via `csc.exe`.** Needs a Bluetooth LE (4.0+) adapter with
  Bluetooth turned on, and `.NET Framework 4.x` (ships by default on Windows 10/11 -- `csc.exe`
  under `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\` or the 32-bit sibling). If this is
  genuinely missing on a target machine, enabling the ".NET Framework 3.5" Windows Feature pulls in
  4.x on most images.
- **The watch may simply not expose the service right now.** See "Before you start" above --
  confirm the workout/heart-rate-broadcast mode is active on the watch before troubleshooting the
  code. A `-Scan` that finds other real nearby peripherals (phones, headphones, ...) but not the
  watch confirms the script/Bluetooth stack are both fine -- the watch itself just is not
  advertising what this script needs yet.

## Files in this skill

- `scripts/connect_huawei_watch_gt2.ps1` -- parses parameters, scans/discovers/connects over BLE
  via WinRT, parses the standard Heart Rate Measurement characteristic, and streams readings to the
  console and (optionally) a CSV file. Comment-based help (`Get-Help .\connect_huawei_watch_gt2.ps1
  -Full`) documents every parameter.
- `scripts/BleBridge.cs` -- the small, locally compiled C# event bridge described above (source;
  committed). `scripts/BleBridge.dll` is the compiled, regenerable build artifact the `.ps1`
  produces on first run -- not meant to be committed (add `scripts/BleBridge.dll` to a local
  `.gitignore` entry if one is not already covering it).
