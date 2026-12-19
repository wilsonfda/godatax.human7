// BleBridge -- a tiny, local event bridge for Bluetooth LE WinRT APIs.
//
// Why this file exists: Windows PowerShell 5.1 (desktop powershell.exe) can load WinRT types
// (via the "[Namespace.Type,Assembly,ContentType=WindowsRuntime]" syntax) and can await WinRT
// IAsyncOperation<T> calls just fine -- but it cannot reliably receive a WinRT *event*
// (BluetoothLEAdvertisementWatcher.Received, GattCharacteristic.ValueChanged, ...), whether via
// Register-ObjectEvent (which explicitly refuses WinRT events: "Windows PowerShell cannot
// subscribe to Windows RT events") or via a ScriptBlock cast to a TypedEventHandler delegate
// (confirmed, on this project's own dev machine, to silently never invoke the scriptblock when
// the callback arrives on a WinRT background thread -- even for a PLAIN .NET
// System.Timers.Timer.Elapsed event subscribed the same way, which ruled out WinRT itself as the
// cause).
//
// The fix validated on that same machine: a REAL, compiled C# class that subscribes to the WinRT
// event natively (ordinary "+=", no PowerShell involved) and re-exposes every event as an entry
// in a plain, thread-safe ConcurrentQueue<T> -- which the calling PowerShell script then polls
// from its own main loop (TryDequeue). No PowerShell-side event machinery is needed at all this
// way. Compiled on first use by connect_huawei_watch_gt2.ps1 via csc.exe (ships with every
// Windows 10/11 install as part of .NET Framework 4.x) -- no Visual Studio, no NuGet, no extra
// install.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Devices.Bluetooth.GenericAttributeProfile;
using Windows.Storage.Streams;

namespace BleBridge
{
    public class AdvertisementInfo
    {
        public ulong Address;
        public string LocalName;
        public short Rssi;
        public List<string> ServiceUuids;
    }

    // Bridges BluetoothLEAdvertisementWatcher.Received -> a polled queue. Used both for -Scan
    // and for name-based auto-discovery before connecting.
    public class AdvertisementCollector
    {
        public readonly ConcurrentQueue<AdvertisementInfo> Found = new ConcurrentQueue<AdvertisementInfo>();
        private readonly BluetoothLEAdvertisementWatcher _watcher;

        public AdvertisementCollector()
        {
            _watcher = new BluetoothLEAdvertisementWatcher();
            _watcher.ScanningMode = BluetoothLEScanningMode.Active;
            _watcher.Received += OnReceived;
        }

        private void OnReceived(BluetoothLEAdvertisementWatcher sender, BluetoothLEAdvertisementReceivedEventArgs args)
        {
            var info = new AdvertisementInfo
            {
                Address = args.BluetoothAddress,
                LocalName = args.Advertisement.LocalName,
                Rssi = args.RawSignalStrengthInDBm,
                ServiceUuids = new List<string>()
            };
            foreach (var uuid in args.Advertisement.ServiceUuids) info.ServiceUuids.Add(uuid.ToString());
            Found.Enqueue(info);
        }

        public void Start() { _watcher.Start(); }
        public void Stop() { _watcher.Stop(); _watcher.Received -= OnReceived; }
    }

    public class CharacteristicReading
    {
        public DateTime Timestamp;
        public byte[] Data;
    }

    // Bridges one already-connected GattCharacteristic's ValueChanged -> a polled queue. Used for
    // the Heart Rate Measurement (0x2A37) notifications once the caller has already subscribed
    // (WriteClientCharacteristicConfigurationDescriptorAsync(Notify)) via plain async/await code
    // in the calling PowerShell script -- this class only relays the resulting notifications, it
    // never touches the CCCD itself.
    public class CharacteristicNotifyCollector
    {
        public readonly ConcurrentQueue<CharacteristicReading> Readings = new ConcurrentQueue<CharacteristicReading>();
        private readonly GattCharacteristic _characteristic;

        public CharacteristicNotifyCollector(GattCharacteristic characteristic)
        {
            _characteristic = characteristic;
            _characteristic.ValueChanged += OnValueChanged;
        }

        private void OnValueChanged(GattCharacteristic sender, GattValueChangedEventArgs args)
        {
            IBuffer buffer = args.CharacteristicValue;
            byte[] bytes = new byte[buffer.Length];
            using (DataReader reader = DataReader.FromBuffer(buffer))
            {
                reader.ReadBytes(bytes);
            }
            Readings.Enqueue(new CharacteristicReading { Timestamp = DateTime.Now, Data = bytes });
        }

        public void Stop()
        {
            _characteristic.ValueChanged -= OnValueChanged;
        }
    }
}
