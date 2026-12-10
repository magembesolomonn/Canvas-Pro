using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

internal static class AssociatedApps {
    private const uint IgnoreUnknownType = 0x400;
    private const uint Executable = 2;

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
            Console.WriteLine(Encode(path) + "\t" + Encode(name));
        }
    }
}
