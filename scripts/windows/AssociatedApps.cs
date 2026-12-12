using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

internal static class AssociatedApps {
    private const uint IgnoreUnknownType = 0x400;
    private const uint Executable = 2;
    private const uint UseClassName = 0x1;
    private const uint NoAsync = 0x100;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ShellExecuteInfo {
        public int Size;
        public uint Mask;
        public IntPtr Window;
        public string Verb;
        public string File;
        public string Parameters;
        public string Directory;
        public int Show;
        public IntPtr Instance;
        public IntPtr IdList;
        public string Class;
        public IntPtr ClassKey;
        public uint HotKey;
        public IntPtr Icon;
        public IntPtr Process;
    }

    [DllImport("shell32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShellExecuteExW(ref ShellExecuteInfo info);

    [DllImport("shlwapi.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern int AssocQueryStringW(uint flags, uint kind, string association, string verb, StringBuilder value, ref uint size);

    private static string FindExecutable(string association) {
        var output = new StringBuilder(32768);
        uint size = (uint)output.Capacity;
        if (AssocQueryStringW(IgnoreUnknownType, Executable, association, "open", output, ref size) != 0) return null;
        return output.ToString().Trim('"');
    }

    private static string Encode(string value) {
        return Convert.ToBase64String(Encoding.UTF8.GetBytes(value));
    }

    public static void List(string file) {
        string ext = Path.GetExtension(file);
        if (string.IsNullOrEmpty(ext)) return;
        var associations = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ext };
        string userKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\" + ext;
        using (var user = Registry.CurrentUser.OpenSubKey(userKey + @"\OpenWithProgids"))
        using (var computer = Registry.ClassesRoot.OpenSubKey(ext + @"\OpenWithProgids"))
        using (var recent = Registry.CurrentUser.OpenSubKey(userKey + @"\OpenWithList"))
        using (var suggested = Registry.ClassesRoot.OpenSubKey(ext + @"\OpenWithList")) {
            if (user != null) associations.UnionWith(user.GetValueNames());
            if (computer != null) associations.UnionWith(computer.GetValueNames());
            if (suggested != null) {
                foreach (string app in suggested.GetSubKeyNames()) associations.Add(@"Applications\" + app);
            }
            if (recent != null) {
                foreach (string key in recent.GetValueNames()) {
                    if (key == "MRUList") continue;
                    string app = recent.GetValue(key) as string;
                    if (!string.IsNullOrEmpty(app)) associations.Add(@"Applications\" + app);
                }
            }
        }
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string association in associations) {
            if (string.IsNullOrWhiteSpace(association)) continue;
            string path = FindExecutable(association);
            if (string.IsNullOrEmpty(path) || !File.Exists(path) || !Path.GetExtension(path).Equals(".exe", StringComparison.OrdinalIgnoreCase) || !seen.Add(path)) continue;
            string name = FileVersionInfo.GetVersionInfo(path).FileDescription;
            if (string.IsNullOrWhiteSpace(name)) name = Path.GetFileNameWithoutExtension(path);
            Console.WriteLine(Encode(path) + "\t" + Encode(name) + "\t" + Encode(association));
        }
    }

    public static void Open(string file, string association) {
        bool useDefault = association.Equals(Path.GetExtension(file), StringComparison.OrdinalIgnoreCase);
        var info = new ShellExecuteInfo {
            Size = Marshal.SizeOf(typeof(ShellExecuteInfo)),
            Mask = NoAsync | (useDefault ? 0u : UseClassName),
            Verb = "open",
            File = file,
            Class = useDefault ? null : association,
            Show = 1
        };
        if (!ShellExecuteExW(ref info)) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
}
