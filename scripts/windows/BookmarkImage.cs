using System;
using System.IO;
using System.Linq;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal static class BookmarkImage {
    public static int Save(string input, string output, int edge, bool portrait) {
        using (var stream = File.OpenRead(input)) {
            var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.DelayCreation, BitmapCacheOption.OnDemand);
            var frame = decoder.Frames.OrderByDescending(f => (long)f.PixelWidth * f.PixelHeight).First();
            int w = frame.PixelWidth, h = frame.PixelHeight;
            if (w <= 0 || h <= 0 || (long)w*h > 40000000 || (portrait && h < w*1.15)) return 2;
            double scale = Math.Min(1.0, (double)edge/Math.Max(w,h));
            BitmapSource source = frame;
            if (scale < 1) source = new TransformedBitmap(frame,new ScaleTransform(scale,scale));
            BitmapEncoder encoder = Path.GetExtension(output)==".png" ? (BitmapEncoder)new PngBitmapEncoder() : new JpegBitmapEncoder { QualityLevel=82 };
            encoder.Frames.Add(BitmapFrame.Create(source));
            using (var file = File.Create(output)) encoder.Save(file);
        }
        return 0;
    }
}
