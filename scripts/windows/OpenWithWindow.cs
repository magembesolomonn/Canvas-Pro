using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Windows.Forms;

internal static class OpenWithWindow {
    [ComImport, Guid("973810ae-9599-4b88-9e4d-6ee98c9552da"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IEnumAssocHandlers {
        [PreserveSig] int Next(uint count, out IAssocHandler handler, out uint fetched);
    }

    [ComImport, Guid("f04061ac-1659-4a3f-a954-775aa57fc083"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAssocHandler {
        void GetName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int GetUIName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void GetIconLocation([MarshalAs(UnmanagedType.LPWStr)] out string path, out int index);
        [PreserveSig] int IsRecommended();
        void MakeDefault([MarshalAs(UnmanagedType.LPWStr)] string description);
        void Invoke(System.Runtime.InteropServices.ComTypes.IDataObject data);
    }

    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem {
        void BindToHandler(IBindCtx context, ref Guid handler, ref Guid iid, out System.Runtime.InteropServices.ComTypes.IDataObject data);
    }

    [DllImport("shell32.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern int SHAssocEnumHandlers(string extension, uint filter, out IEnumAssocHandlers handlers);

    [DllImport("shell32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string file, IBindCtx context, ref Guid iid, out IShellItem item);

    private sealed class Owner : IWin32Window {
        public IntPtr Handle { get; private set; }
        public Owner(IntPtr handle) { Handle = handle; }
    }

    private sealed class Choice {
        public readonly string Name;
        public readonly IAssocHandler Handler;
        public Choice(string name, IAssocHandler handler) { Name = name; Handler = handler; }
        public override string ToString() { return Name; }
    }

    private static void AddAssociatedApps(ListBox apps, string extension) {
        if (string.IsNullOrEmpty(extension)) return;
        IEnumAssocHandlers handlers;
        if (SHAssocEnumHandlers(extension, 0, out handlers) < 0) return;
        try {
            IAssocHandler handler;
            uint fetched;
            while (handlers.Next(1, out handler, out fetched) == 0 && fetched == 1) {
                string name;
                if (handler.GetUIName(out name) >= 0 && !string.IsNullOrWhiteSpace(name))
                    apps.Items.Add(new Choice(name, handler));
                else
                    Marshal.ReleaseComObject(handler);
            }
        } finally {
            Marshal.ReleaseComObject(handlers);
        }
    }

    private static void OpenAssociatedApp(IAssocHandler handler, string file) {
        Guid itemId = typeof(IShellItem).GUID;
        Guid bindDataObject = new Guid("b8c0bd9f-ed24-455c-83e6-d5390c4fe8c4");
        Guid dataId = typeof(System.Runtime.InteropServices.ComTypes.IDataObject).GUID;
        IShellItem item;
        SHCreateItemFromParsingName(file, null, ref itemId, out item);
        try {
            System.Runtime.InteropServices.ComTypes.IDataObject data;
            item.BindToHandler(null, ref bindDataObject, ref dataId, out data);
            try { handler.Invoke(data); }
            finally { Marshal.ReleaseComObject(data); }
        } finally {
            Marshal.ReleaseComObject(item);
        }
    }

    public static void Show(string file, string name, IntPtr owner) {
        Application.OleRequired();
        using (var form = new Form {
            Text = "Open With", ClientSize = new Size(420, 290), StartPosition = FormStartPosition.CenterParent,
            AutoScaleMode = AutoScaleMode.Font, FormBorderStyle = FormBorderStyle.FixedDialog,
            ShowInTaskbar = false, MaximizeBox = false, MinimizeBox = false
        })
        using (var apps = new ListBox { Sorted = true, AccessibleName = "Associated apps" }) {
            var title = new Label { Text = "Choose an app for " + name, AutoEllipsis = true, UseMnemonic = false };
            var browse = new Button { Text = "Browse…", AutoSize = true };
            var open = new Button { Text = "Open", AutoSize = true, DialogResult = DialogResult.OK, Enabled = false };
            var cancel = new Button { Text = "Cancel", AutoSize = true, DialogResult = DialogResult.Cancel };
            title.SetBounds(16, 16, 388, 26);
            apps.SetBounds(16, 48, 388, 184);
            browse.Location = new Point(16, 246);
            open.Location = new Point(238, 246);
            cancel.Location = new Point(326, 246);
            form.Controls.AddRange(new Control[] { title, apps, browse, open, cancel });
            form.AcceptButton = open;
            form.CancelButton = cancel;
            apps.SelectedIndexChanged += (sender, e) => { open.Enabled = apps.SelectedIndex >= 0; };
            apps.DoubleClick += (sender, e) => { if (open.Enabled) open.PerformClick(); };
            string program = null;
            browse.Click += (sender, e) => {
                using (var picker = new OpenFileDialog {
                    Title = "Choose an app", Filter = "Applications (*.exe)|*.exe",
                    InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)
                }) {
                    if (picker.ShowDialog(form) != DialogResult.OK) return;
                    program = picker.FileName;
                    form.DialogResult = DialogResult.OK;
                }
            };
            try {
                AddAssociatedApps(apps, Path.GetExtension(file));
                if (apps.Items.Count > 0) apps.SelectedIndex = 0;
                else form.ActiveControl = browse;
                if (form.ShowDialog(new Owner(owner)) != DialogResult.OK) return;
                if (program != null) {
                    using (Process.Start(new ProcessStartInfo(program, "\"" + file + "\"") { UseShellExecute = false })) {}
                } else {
                    OpenAssociatedApp(((Choice)apps.SelectedItem).Handler, file);
                }
            } finally {
                foreach (Choice app in apps.Items) Marshal.ReleaseComObject(app.Handler);
            }
        }
    }
}
