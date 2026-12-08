using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Windows.Forms;

internal static class PreviewWindow {
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [ComImport, Guid("8895B1C6-B41F-4C1C-A562-0D564250836F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPreviewHandler {
        void SetWindow(IntPtr parent, ref Rect bounds);
        void SetRect(ref Rect bounds);
        void DoPreview();
        void Unload();
        void SetFocus();
        void QueryFocus(out IntPtr window);
        [PreserveSig] int TranslateAccelerator(IntPtr message);
    }
    [ComImport, Guid("B824B49D-22AC-4161-AC8A-9916E8FA3F7F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IInitializeWithStream { void Initialize(IStream stream, uint mode); }
    [DllImport("shlwapi.dll", CharSet=CharSet.Unicode)]
    private static extern int AssocQueryStringW(uint flags, uint type, string extension, string extra, StringBuilder value, ref uint size);
    [DllImport("shlwapi.dll", CharSet=CharSet.Unicode, PreserveSig=false)]
    private static extern void SHCreateStreamOnFileEx(string path, uint mode, uint attributes, bool create, IntPtr template, out IStream stream);
    [DllImport("ole32.dll", PreserveSig=false)]
    private static extern void CoCreateInstance(ref Guid clsid, IntPtr outer, uint context, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPreviewHandler handler);

    public static int Show(string path, string title) {
        using (var form = new Form()) {
            form.Text = title;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.ClientSize = new Size(800, 600);
            form.KeyPreview = true;
            form.KeyDown += (s,e) => { if (e.KeyCode == Keys.Escape) form.Close(); };
            IPreviewHandler handler = null;
            IStream stream = null;
            Rect bounds = new Rect { Right = form.ClientSize.Width, Bottom = form.ClientSize.Height };
            try {
                Guid iid = typeof(IPreviewHandler).GUID;
                uint length = 64;
                var value = new StringBuilder((int)length);
                Marshal.ThrowExceptionForHR(AssocQueryStringW(0, 16, Path.GetExtension(path), iid.ToString("B"), value, ref length));
                Guid clsid = new Guid(value.ToString());
                CoCreateInstance(ref clsid, IntPtr.Zero, 4, ref iid, out handler);
                SHCreateStreamOnFileEx(path, 32, 0, false, IntPtr.Zero, out stream);
                ((IInitializeWithStream)handler).Initialize(stream, 0);
                handler.SetWindow(form.Handle, ref bounds);
                handler.DoPreview();
                form.Resize += (s,e) => { bounds.Right=form.ClientSize.Width; bounds.Bottom=form.ClientSize.Height; handler.SetRect(ref bounds); };
                Application.Run(form);
                return 0;
            } catch (COMException) { return 2; }
            catch (FormatException) { return 2; }
            catch (InvalidCastException) { return 2; }
            finally {
                if (handler != null) { try { handler.Unload(); } catch(COMException) {} Marshal.ReleaseComObject(handler); }
                if (stream != null) Marshal.ReleaseComObject(stream);
            }
        }
    }
}
