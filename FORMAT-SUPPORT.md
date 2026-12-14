# Canvas Pro preview formats

All file types can be imported, tagged, collected, exported and stored without changing their originals. Preview support is separate from storage support.

| Format | Preview implementation and limits |
| --- | --- |
| Word (DOCX, DOC), RTF, ODT | Scrollable document reader for paragraphs, tables, embedded raster images, headers, footers and notes. macOS converts DOC, RTF and ODT for reading. Windows renders DOCX in the app and offers Windows preview and Open With for DOC, RTF and ODT. Use Quick Look or Open original for exact pagination, charts, embedded objects or protected files. |
| After Effects (AEP, AEPX, AET, AETX) | Shows a system thumbnail when available on macOS or Windows. Open original uses the associated application. Composition playback and linked footage require After Effects. |
| Excel (XLSX), PowerPoint (PPTX) | In-app worksheet values and slide text. Use the original for exact formatting, charts, animations and embedded objects. Embedded package thumbnails appear in the gallery when present. |
| Excel (XLS), PowerPoint (PPT) | Windows offers the installed preview handler and Open With. macOS uses Quick Look when a preview provider is available. |
| Illustrator (AI) | PDF-compatible files open in the in-app PDF viewer. Files without a PDF representation require Illustrator or another compatible application. |
| Pages, Numbers, Keynote | System preview when available, with Quick Look or Windows preview and Open original. |
| PDF | In-app PDF viewer with page navigation. |
| WAV, Ogg, Opus, MP3, M4A, AAC, FLAC, AIFF | In-app audio player. Playback depends on the codec inside the file. WAV and Ogg Opus playback verified. |
| PSD / PSB | Saved Photoshop composite in the gallery and zoomable preview on both platforms. Large or unsupported composites fall back to the system preview when available. |
| JPEG, JFIF, JPE, PNG, GIF, WebP, AVIF | In-app image viewer with zoom. JPEG, GIF, WebP and AVIF decoding verified with image fixtures. |
| JPEG XL (`jxl`, `jpegxl`) | macOS ImageIO / native image preview; depends on macOS decoder availability. |
| EPS | Bundled Ghostscript WebAssembly rasterizer in a disposable worker, with a 15-second decoding limit. No external application required. |
| INSP | Standard JPEG-compatible INSP images decode directly; other variants depend on native macOS decoding. |
| H.265 / HEVC | Video playback in a supported container such as MP4 or MOV, subject to the Mac's hardware/OS decoder. Raw `.h265` / `.hevc` streams may need conversion to MP4. |
| GIFV, 3GP | Video player; GIFV must contain actual playable video bytes, not an HTML redirect page. Codec support depends on Chromium/macOS. |
| SWF | Bundled Ruffle engine, loaded on demand. Compatibility depends on Ruffle's Flash feature support. External scripts, URLs and networking are restricted. |
| EPUB | Built-in offline chapter reader with gallery cover art when the EPUB declares a raster cover. Reflowable text and embedded raster images; no DRM, scripts or fixed-layout fidelity guarantee. |
| HTML / MHTML | Static, sanitized offline content reader. Scripts and remote content are disabled. HTML folder sidecar resources aren't copied automatically. MHTML extracts embedded raster images and the first HTML body. |
| 3DS, 3MF, DAE, PLY, STL, GLB | Interactive local 3D preview: orbit, pan and zoom. Geometry/material support depends on the loader; external sidecar textures aren't loaded. GLB with unsupported compression extensions may need re-exporting. |
| IFC | Interactive geometry preview using bundled web-ifc. Not a BIM property editor. |

The 3D and document engines are loaded only when their files are opened. Interactive files are limited to 150 MB, EPUB archive expansion to 100 MB total / 32 MB per entry. Original files remain available for export if a preview cannot be decoded.

Small isolated fixtures verify PSD, HTML, MHTML, EPUB, EPS, all seven listed 3D formats and SWF. These verify integration and representative decoding, not every variant of each format. AFX, EVA and VAP were excluded at the user's request.

Rebuild local viewer bundles after changing `scripts/viewers/formats.mjs` with `npm run build:viewers`. Engines: Three.js (MIT), fflate (MIT), web-ifc (MPL-2.0), Ruffle (MIT/Apache-2.0), Ghostscript WASM (AGPL-3.0); notices are packaged in `src/vendor`.

Decoder source: [Ghostscript WASM](https://github.com/jsscheller/ghostscript-wasm), [web-ifc](https://github.com/ThatOpen/engine_web-ifc), [Three.js](https://github.com/mrdoob/three.js), [Ruffle](https://github.com/ruffle-rs/ruffle), [fflate](https://github.com/101arrowz/fflate). Installed versions are pinned in package-lock.json.

## Reliability release 0.7.0

STL, PLY, 3DS and IFC decoding runs in disposable background workers. Closing or changing the preview terminates its worker. These decoders limit decoded geometry to 256 MB and 50,000 meshes, with a 60-second decoding limit. GLB, DAE and 3MF retain their existing renderer loaders. Native waveform generation already runs out of process; queued analysis now prioritizes previews and cancels offscreen background jobs.
