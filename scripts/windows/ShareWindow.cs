using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading.Tasks;
using System.Windows.Forms;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;

internal static class ShareWindow {
    [ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IManagerInterop {
        void GetForWindow(IntPtr window, ref Guid iid, [MarshalAs(UnmanagedType.IInspectable)] out object manager);
        void ShowShareUIForWindow(IntPtr window);
    }

    private static Task<StorageFile> OpenFile(string path) {
        var result = new TaskCompletionSource<StorageFile>();
        var operation = StorageFile.GetFileFromPathAsync(path);
        operation.Completed = (completed, status) => {
            try { result.SetResult(completed.GetResults()); }
            catch (Exception error) { result.SetException(error); }
        };
        return result.Task;
    }

    public static int Show(string[] paths) {
        if (paths.Length == 0) throw new ArgumentException("Select files to share.");
        var interop = (IManagerInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(DataTransferManager));
        using (var owner = new Form()) {
            owner.Text = "Share from Canvas Pro";
            owner.StartPosition = FormStartPosition.CenterScreen;
            owner.ClientSize = new System.Drawing.Size(340, 80);
            var label = new Label { Dock = DockStyle.Fill, TextAlign = System.Drawing.ContentAlignment.MiddleCenter,
                Text = paths.Length == 1 ? System.IO.Path.GetFileName(paths[0]) : paths.Length + " selected files" };
            owner.Controls.Add(label);
            var iid = typeof(DataTransferManager).GUID;
            object managerObject;
            interop.GetForWindow(owner.Handle, ref iid, out managerObject);
            var manager = (DataTransferManager)managerObject;
            manager.DataRequested += async (sender, args) => {
                var request = args.Request;
                var deferral = request.GetDeferral();
                try {
                    var items = new List<IStorageItem>();
                    foreach (var path in paths) items.Add(await OpenFile(path));
                    request.Data.Properties.Title = label.Text;
                    request.Data.SetStorageItems(items, true);
                    request.Data.ShareCompleted += (data, result) => { if (!owner.IsDisposed) owner.BeginInvoke(new Action(owner.Close)); };
                } catch (Exception error) { request.FailWithDisplayText(error.Message); }
                finally { deferral.Complete(); }
            };
            owner.Shown += (s,e) => owner.BeginInvoke(new Action(() => interop.ShowShareUIForWindow(owner.Handle)));
            Application.Run(owner);
            GC.KeepAlive(manager);
        }
        return 0;
    }
}
