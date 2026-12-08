using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;

internal static class CaptureHost {
    private static byte[] ReadBytes(Stream input, int count) {
        var bytes = new byte[count];
        int offset = 0;
        while (offset < count) {
            int n = input.Read(bytes, offset, count-offset);
            if (n == 0) throw new EndOfStreamException();
            offset += n;
        }
        return bytes;
    }
    private static byte[] ReadFrame(Stream input, int limit) {
        int size = BitConverter.ToInt32(ReadBytes(input,4),0);
        if (size <= 0 || size > limit) throw new IOException("Invalid capture message length.");
        return ReadBytes(input,size);
    }
    private static void WriteFrame(Stream output, byte[] bytes) {
        output.Write(BitConverter.GetBytes(bytes.Length),0,4);
        output.Write(bytes,0,bytes.Length);
        output.Flush();
    }
    public static int Relay() {
        var output = Console.OpenStandardOutput();
        try {
            var request = ReadFrame(Console.OpenStandardInput(),64*1024*1024);
            var record = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"Canvas Pro","Bridge","active-pipe");
            var deadline = Stopwatch.StartNew();
            bool launched = false;
            while (deadline.ElapsedMilliseconds < 12000) {
                NamedPipeClientStream pipe = null;
                try {
                    string address = File.ReadAllText(record);
                    const string prefix = @"\\.\pipe\";
                    Guid identifier;
                    if (!address.StartsWith(prefix+"canvas-pro-", StringComparison.Ordinal) ||
                        !Guid.TryParseExact(address.Substring(prefix.Length+11),"D",out identifier)) throw new IOException("Invalid capture endpoint.");
                    pipe = new NamedPipeClientStream(".",address.Substring(prefix.Length),PipeDirection.InOut);
                    pipe.Connect(200);
                } catch (Exception error) {
                    if (pipe != null) pipe.Dispose();
                    if (!(error is IOException || error is TimeoutException)) throw;
                    if (!launched) {
                        var start = new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Canvas Pro.exe"));
                        start.UseShellExecute=false;
                        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
                        using (Process.Start(start)) {}
                        launched=true;
                    }
                    Thread.Sleep(150);
                    continue;
                }
                using (pipe) {
                    WriteFrame(pipe,request);
                    WriteFrame(output,ReadFrame(pipe,1024*1024));
                }
                return 0;
            }
            throw new IOException("Open Canvas Pro and choose a library before saving.");
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
            WriteFrame(output,Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"Canvas Pro could not connect. Open Canvas Pro and choose a library, then try again.\"}"));
            return 1;
        }
    }
}
