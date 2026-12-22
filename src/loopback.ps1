# Captures the audio of ONE application (Spotify / Apple Music) with Windows' per-process loopback
# (Windows 10 2004+) and writes it to stdout as raw 32-bit float, 48 kHz, stereo PCM.
# Prints "READY" on stderr once audio capture is running. Exits when stdin closes (the app quit).
param([string]$App = 'Spotify', [int]$TargetPid = 0)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Threading;
using System.Runtime.InteropServices;

[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivateAudioInterfaceAsyncOperation {
  [PreserveSig] int GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
}
[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivateAudioInterfaceCompletionHandler {
  [PreserveSig] int ActivateCompleted(IActivateAudioInterfaceAsyncOperation op);
}
[ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAgileObject { }
[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioClient {
  [PreserveSig] int Initialize(int shareMode, uint streamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr audioSessionGuid);
  [PreserveSig] int GetBufferSize(out uint n);
  [PreserveSig] int GetStreamLatency(out long l);
  [PreserveSig] int GetCurrentPadding(out uint n);
  [PreserveSig] int IsFormatSupported(int shareMode, IntPtr pFormat, out IntPtr closest);
  [PreserveSig] int GetMixFormat(out IntPtr fmt);
  [PreserveSig] int GetDevicePeriod(out long def, out long min);
  [PreserveSig] int Start();
  [PreserveSig] int Stop();
  [PreserveSig] int Reset();
  [PreserveSig] int SetEventHandle(IntPtr h);
  [PreserveSig] int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
}
[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioCaptureClient {
  [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devPos, out ulong qpcPos);
  [PreserveSig] int ReleaseBuffer(uint frames);
  [PreserveSig] int GetNextPacketSize(out uint frames);
}

public class Handler : IActivateAudioInterfaceCompletionHandler, IAgileObject {
  public ManualResetEvent Done = new ManualResetEvent(false);
  public int ActivateCompleted(IActivateAudioInterfaceAsyncOperation op) { Done.Set(); return 0; }
}

public static class Cap {
  [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
  static extern void ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid riid, IntPtr activationParams, IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation op);

  public static int Run(uint pid) {
    // stop when the app closes our stdin
    var t = new Thread(() => { try { var s = Console.OpenStandardInput(); var b = new byte[64]; while (s.Read(b, 0, b.Length) > 0) { } } catch { } Environment.Exit(0); });
    t.IsBackground = true; t.Start();

    // AUDIOCLIENT_ACTIVATION_PARAMS { type = PROCESS_LOOPBACK(1), { pid, mode = INCLUDE_TARGET_PROCESS_TREE(0) } }
    IntPtr ap = Marshal.AllocHGlobal(12);
    Marshal.WriteInt32(ap, 0, 1); Marshal.WriteInt32(ap, 4, (int)pid); Marshal.WriteInt32(ap, 8, 0);
    // PROPVARIANT { vt = VT_BLOB(65), blob { size, pointer } }  (x64 layout)
    IntPtr pv = Marshal.AllocHGlobal(24);
    for (int i = 0; i < 24; i += 8) Marshal.WriteInt64(pv, i, 0);
    Marshal.WriteInt16(pv, 0, 65); Marshal.WriteInt32(pv, 8, 12); Marshal.WriteIntPtr(pv, 16, ap);

    var h = new Handler(); IActivateAudioInterfaceAsyncOperation op;
    Guid iid = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, pv, h, out op);
    if (!h.Done.WaitOne(8000)) { Console.Error.WriteLine("ERR activation timed out"); return 2; }
    int hr; object o; op.GetActivateResult(out hr, out o);
    if (hr != 0 || o == null) { Console.Error.WriteLine("ERR activate 0x" + hr.ToString("X")); return 3; }
    var client = (IAudioClient)o;

    // 32-bit float, 48 kHz, stereo
    IntPtr fmt = Marshal.AllocHGlobal(18);
    Marshal.WriteInt16(fmt, 0, 3); Marshal.WriteInt16(fmt, 2, 2); Marshal.WriteInt32(fmt, 4, 48000);
    Marshal.WriteInt32(fmt, 8, 48000 * 8); Marshal.WriteInt16(fmt, 12, 8); Marshal.WriteInt16(fmt, 14, 32); Marshal.WriteInt16(fmt, 16, 0);
    const uint LOOPBACK = 0x00020000, EVENTCB = 0x00040000, AUTOCONV = 0x80000000, SRCQ = 0x08000000;
    int r = client.Initialize(0, LOOPBACK | EVENTCB | AUTOCONV | SRCQ, 2000000, 0, fmt, IntPtr.Zero);
    if (r != 0) { Console.Error.WriteLine("ERR init 0x" + r.ToString("X")); return 4; }
    var ev = new AutoResetEvent(false);
    client.SetEventHandle(ev.SafeWaitHandle.DangerousGetHandle());
    Guid cid = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"); object so;
    r = client.GetService(ref cid, out so);
    if (r != 0) { Console.Error.WriteLine("ERR service 0x" + r.ToString("X")); return 5; }
    var cc = (IAudioCaptureClient)so;
    r = client.Start();
    if (r != 0) { Console.Error.WriteLine("ERR start 0x" + r.ToString("X")); return 6; }
    Console.Error.WriteLine("READY"); Console.Error.Flush();

    var stdout = Console.OpenStandardOutput(); byte[] buf = new byte[0];
    while (true) {
      ev.WaitOne(100);
      uint n;
      while (cc.GetNextPacketSize(out n) == 0 && n > 0) {
        IntPtr data; uint frames, flags; ulong dp, qp;
        if (cc.GetBuffer(out data, out frames, out flags, out dp, out qp) != 0) break;
        int bytes = (int)frames * 8;
        if (buf.Length < bytes) buf = new byte[bytes];
        if ((flags & 2) != 0) Array.Clear(buf, 0, bytes); else Marshal.Copy(data, buf, 0, bytes);
        cc.ReleaseBuffer(frames);
        try { stdout.Write(buf, 0, bytes); stdout.Flush(); } catch { return 0; }
      }
    }
  }
}
'@

if ($TargetPid -gt 0) { exit ([Cap]::Run([uint32]$TargetPid)) }
$pat = if ($App -match 'apple|itunes|music') { 'AppleMusic|iTunes' } else { [regex]::Escape(($App -replace '!.*$', '' -replace '\.exe$', '')) }
$all = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match $pat })
if (-not $all.Count) { [Console]::Error.WriteLine('ERR no process for ' + $App); exit 1 }
$ids = $all | ForEach-Object { $_.ProcessId }
$root = $all | Where-Object { $ids -notcontains $_.ParentProcessId } | Select-Object -First 1
exit ([Cap]::Run([uint32]$root.ProcessId))
