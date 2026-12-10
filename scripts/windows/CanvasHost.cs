using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Specialized;
using System.Windows.Forms;
using System.Text;
using System.Runtime.InteropServices;
class CanvasHost {
    private const uint OpenWithExecute = 0x00000004;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct OpenAsInfo {
        public string File;
        public string Class;
        public uint Flags;
    }

    [DllImport("shell32.dll", ExactSpelling = true)]
    private static extern int SHOpenWithDialog(IntPtr owner, ref OpenAsInfo info);

    [STAThread]
    static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "--clipboard-read") {
                foreach (string file in Clipboard.GetFileDropList())
                    Console.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(file)));
                return 0;
            }
            if (args.Length == 1 && args[0] == "--clipboard-write") {
                var files = new StringCollection();
                string line;
                while ((line = Console.ReadLine()) != null)
                    files.Add(Encoding.UTF8.GetString(Convert.FromBase64String(line)));
                Clipboard.SetFileDropList(files);
                return 0;
            }
            if (args.Length == 2 && args[0] == "--dimensions") {
                using (var stream = File.OpenRead(args[1]))
                using (var image = System.Drawing.Image.FromStream(stream, false, false))
                    Console.WriteLine(image.Width + "x" + image.Height);
                return 0;
            }
            if (args.Length == 3 && args[0] == "--preview") return PreviewWindow.Show(args[1], args[2]);
            if (args.Length == 3 && args[0] == "--open-with") {
                Application.OleRequired();
                var info = new OpenAsInfo { File = args[1], Flags = OpenWithExecute };
                var owner = new IntPtr(long.Parse(args[2], System.Globalization.CultureInfo.InvariantCulture));
                int result = SHOpenWithDialog(owner, ref info);
                if (result < 0 && result != unchecked((int)0x800704C7) && result != unchecked((int)0x80004004))
                    Marshal.ThrowExceptionForHR(result);
                return 0;
            }
            if (args.Length == 1 && args[0] == "--share") {
                var paths = new System.Collections.Generic.List<string>();
                string line;
                while ((line = Console.ReadLine()) != null)
                    paths.Add(Encoding.UTF8.GetString(Convert.FromBase64String(line)));
                return ShareWindow.Show(paths.ToArray());
            }
            if (args.Length == 5 && args[0] == "--bookmark-image")
                return BookmarkImage.Save(args[1], args[2], int.Parse(args[3]), args[4]=="portrait");
            return CaptureHost.Relay();
        } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
