// Camera photos sent in messages are resized before upload. Clinical photos
// (for example a rash) keep a long side of 2560 px at high JPEG quality, which
// stays sharp on any clinic screen while cutting multi-megabyte phone photos.
// Screenshots and scans (PNG) are never re-encoded: lossy JPEG would blur text.
// Any failure sends the original file unchanged.
const maxSide = 2560;
const quality = 0.92;
// Small enough already: re-encoding would only cost quality.
const keepBelowBytes = 1.5 * 1024 * 1024;
// Use the resized file only when it saves at least this share of the size.
const minSaving = 0.2;
// Skip decoding images beyond what phones and canvases handle reliably.
const maxPixels = 50_000_000;

type Decoded = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    // from-image applies the camera's EXIF rotation before EXIF is dropped.
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => {},
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encode(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
}

/** Returns a smaller JPEG for large camera photos, otherwise the original file. */
export async function prepareMessagePhoto(file: File): Promise<File> {
  if (!["image/jpeg", "image/webp"].includes(file.type)) return file;
  let decoded: Decoded | null = null;
  try {
    decoded = await decode(file);
    const { width, height } = decoded;
    if (!width || !height || width * height > maxPixels) return file;
    const longest = Math.max(width, height);
    if (longest <= maxSide && file.size <= keepBelowBytes) return file;
    const scale = Math.min(1, maxSide / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no transparency; WebP alpha becomes white rather than black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    const blob = await encode(canvas);
    if (!blob || blob.size > file.size * (1 - minSaving)) return file;
    const name = file.name.replace(/\.(jpe?g|webp)$/i, "") + ".jpg";
    return new File([blob], name, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    decoded?.close();
  }
}
