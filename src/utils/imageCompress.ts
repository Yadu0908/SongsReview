const MAX_DIMENSION = 1024
const SKIP_BYTES_THRESHOLD = 120 * 1024
const WEBP_QUALITY = 0.84
const JPEG_QUALITY = 0.84

function replaceExtension(fileName: string, newExt: string): string {
  const dot = fileName.lastIndexOf('.')
  const base = dot > 0 ? fileName.slice(0, dot) : fileName
  return `${base}.${newExt}`
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

async function decodeImage(file: File): Promise<{
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  dispose: () => void
} | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        dispose: () => bitmap.close(),
      }
    } catch {
      // Fall back to HTMLImageElement decoding.
    }
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        dispose: () => URL.revokeObjectURL(url),
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}

/**
 * Downscales and compresses large cover images in the browser before upload
 * (max 1024px side, WebP with JPEG fallback). Keeps the original file if it is
 * already small, animated (GIF), or if compression does not reduce size.
 */
export async function compressCoverImage(file: File): Promise<File> {
  const mime = file.type.split(';')[0]?.trim().toLowerCase() ?? ''
  if (mime === 'image/gif' || file.name.toLowerCase().endsWith('.gif')) {
    return file
  }
  if (file.size <= SKIP_BYTES_THRESHOLD) {
    return file
  }

  const decoded = await decodeImage(file)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return file
  }

  try {
    const longest = Math.max(decoded.width, decoded.height)
    const scale = longest > MAX_DIMENSION ? MAX_DIMENSION / longest : 1
    const targetW = Math.max(1, Math.round(decoded.width * scale))
    const targetH = Math.max(1, Math.round(decoded.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return file
    }
    decoded.draw(ctx, targetW, targetH)

    let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY)
    let ext = 'webp'
    let outMime = 'image/webp'
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY)
      ext = 'jpg'
      outMime = 'image/jpeg'
    }
    if (!blob || blob.size >= file.size) {
      return file
    }
    return new File([blob], replaceExtension(file.name, ext), {
      type: outMime,
      lastModified: file.lastModified,
    })
  } catch {
    return file
  } finally {
    decoded.dispose()
  }
}
