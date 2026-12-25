import { useContext } from 'react'
import { UploadContext, type UploadContextValue } from '../context/uploadContext.ts'

export function useUploads(): UploadContextValue {
  const ctx = useContext(UploadContext)
  if (!ctx) {
    throw new Error('useUploads must be used within UploadProvider')
  }
  return ctx
}
