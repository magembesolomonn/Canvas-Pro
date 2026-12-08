using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Specialized;
using System.Windows.Forms;
using System.Text;
class CanvasHost {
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
            if (args.Length == 1 && args[0] == "--share") {
                var paths = new System.Collections.Generic.List<string>();
                string line;
                while ((line = Console.ReadLine()) != null)
                    paths.Add(Encoding.UTF8.GetString(Convert.FromBase64String(line)));
                return ShareWindow.Show(paths.ToArray());
            }
            if (args.Length == 5 && args[0] == "--bookmark-image")
                return BookmarkImage.Save(args[1], args[2], int.Parse(args[3]), args[4]=="portrait");
            string root = AppDomain.CurrentDomain.BaseDirectory;
            var start = new ProcessStartInfo(Path.Combine(root, "Canvas Pro.exe"),
                "\"" + Path.Combine(root, "resources", "app", "electron", "native-host.cjs") + "\"");
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
            using (var host = Process.Start(start)) { host.WaitForExit(); return host.ExitCode; }
        } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
