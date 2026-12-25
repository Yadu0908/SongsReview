import { createContext } from 'react'
import type { UploadJob, UploadSongInput } from '../types/song.ts'

export interface UploadContextValue {
  jobs: UploadJob[]
  isMinimised: boolean
  isOpen: boolean
  startUpload: (input: UploadSongInput) => void
  cancelUpload: (jobId: string) => void
  retryUpload: (jobId: string) => void
  dismissJob: (jobId: string) => void
  closePanel: () => void
  toggleMinimised: () => void
}

export const UploadContext = createContext<UploadContextValue | null>(null)
