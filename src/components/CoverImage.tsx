import { useState } from 'react'

interface CoverImageProps {
  src: string
  alt: string
  className: string
  width?: number
  height?: number
  loading?: 'lazy' | 'eager'
  decoding?: 'async' | 'sync' | 'auto'
  fetchPriority?: 'high' | 'low' | 'auto'
}

/**
 * Cover image with a subtle shimmer placeholder underneath until loaded,
 * avoiding blank boxes while B2/edge serves uncached art.
 */
export function CoverImage({
  src,
  alt,
  className,
  width = 400,
  height = 400,
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
}: CoverImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const isLoaded = loadedSrc === src

  return (
    <span className="cover-frame">
      {!isLoaded ? <span className="cover-frame__skeleton skeleton" aria-hidden="true" /> : null}
      <img
        src={src}
        alt={alt}
        className={isLoaded ? `${className} cover-frame__img is-loaded` : `${className} cover-frame__img`}
        width={width}
        height={height}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        onLoad={() => setLoadedSrc(src)}
        onError={() => setLoadedSrc(src)}
      />
    </span>
  )
}
