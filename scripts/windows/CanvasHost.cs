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
            if (args.Length == 2 && args[0] == "--associated-apps") {
                AssociatedApps.List(args[1]);
                return 0;
            }
            if (args.Length == 3 && args[0] == "--open-associated") {
                AssociatedApps.Open(args[1], args[2]);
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
