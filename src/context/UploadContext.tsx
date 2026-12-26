import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { songKeys } from '../hooks/useSongs.ts'
import { songService } from '../services/songService.ts'
import type { UploadJob, UploadSongInput } from '../types/song.ts'
import { UploadContext } from './uploadContext.ts'

function createJobId(): string {
  return `up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function UploadProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [jobs, setJobs] = useState<UploadJob[]>([])
  const [isMinimised, setIsMinimised] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const controllersRef = useRef<Map<string, AbortController>>(new Map())

  useEffect(() => {
    const controllers = controllersRef.current
    return () => {
      for (const controller of controllers.values()) {
        controller.abort()
      }
      controllers.clear()
    }
  }, [])

  const runJob = useCallback(
    (job: UploadJob) => {
      const controller = new AbortController()
      controllersRef.current.set(job.id, controller)

      void songService
        .upload(
          {
            title: job.title,
            description: job.description,
            lyrics: job.lyrics,
            audioFile: job.audioFile,
            coverFile: job.coverFile,
            allowDownload: job.allowDownload,
          },
          {
            signal: controller.signal,
            onProgress: (percent) => {
              setJobs((prev) =>
                prev.map((item) =>
                  item.id === job.id && item.status === 'uploading'
                    ? { ...item, progress: percent }
                    : item,
                ),
              )
            },
          },
        )
        .then((createdSong) => {
          controllersRef.current.delete(job.id)
          setJobs((prev) =>
            prev.map((item) =>
              item.id === job.id
                ? { ...item, status: 'success', progress: 100, error: null, songId: createdSong.id }
                : item,
            ),
          )
          void queryClient.invalidateQueries({ queryKey: songKeys.all })
        })
        .catch((err: unknown) => {
          controllersRef.current.delete(job.id)
          const isAbort = err instanceof DOMException && err.name === 'AbortError'
          setJobs((prev) =>
            prev.map((item) => {
              if (item.id !== job.id) {
                return item
              }
              if (isAbort) {
                return { ...item, status: 'cancelled', error: 'Upload cancelled' }
              }
              return {
                ...item,
                status: 'error',
                error: err instanceof Error ? err.message : 'Upload failed. Try again.',
              }
            }),
          )
        })
    },
    [queryClient],
  )

  const startUpload = useCallback(
    (input: UploadSongInput) => {
      const job: UploadJob = {
        id: createJobId(),
        title: input.title.trim(),
        description: input.description.trim(),
        lyrics: input.lyrics !== undefined ? input.lyrics.replace(/\r\n?/g, '\n').trim() : '',
        fileName: input.audioFile.name,
        fileSizeBytes: input.audioFile.size,
        audioFile: input.audioFile,
        coverFile: input.coverFile,
        allowDownload: input.allowDownload ?? true,
        progress: 0,
        status: 'uploading',
        error: null,
        songId: null,
        startedAt: Date.now(),
      }
      setJobs((prev) => [job, ...prev])
      setIsOpen(true)
      setIsMinimised(false)
      runJob(job)
    },
    [runJob],
  )

  const cancelUpload = useCallback((jobId: string) => {
    const controller = controllersRef.current.get(jobId)
    if (controller) {
      controller.abort()
    }
  }, [])

  const retryUpload = useCallback(
    (jobId: string) => {
      const target = jobs.find((item) => item.id === jobId)
      if (!target || target.status === 'uploading') {
        return
      }
      const restarted: UploadJob = {
        ...target,
        progress: 0,
        status: 'uploading',
        error: null,
        songId: null,
        startedAt: Date.now(),
      }
      setJobs((prev) => prev.map((item) => (item.id === jobId ? restarted : item)))
      setIsOpen(true)
      setIsMinimised(false)
      runJob(restarted)
    },
    [jobs, runJob],
  )

  const dismissJob = useCallback((jobId: string) => {
    const controller = controllersRef.current.get(jobId)
    if (controller) {
      controller.abort()
      controllersRef.current.delete(jobId)
    }
    setJobs((prev) => {
      const next = prev.filter((item) => item.id !== jobId)
      if (next.length === 0) {
        setIsOpen(false)
      }
      return next
    })
  }, [])

  const closePanel = useCallback(() => {
    const hasActive = jobs.some((job) => job.status === 'uploading')
    if (hasActive) {
      setIsMinimised(true)
      return
    }
    setJobs([])
    setIsOpen(false)
    setIsMinimised(false)
  }, [jobs])

  const toggleMinimised = useCallback(() => {
    setIsMinimised((prev) => !prev)
  }, [])

  const value = useMemo(
    () => ({
      jobs,
      isMinimised,
      isOpen,
      startUpload,
      cancelUpload,
      retryUpload,
      dismissJob,
      closePanel,
      toggleMinimised,
    }),
    [
      jobs,
      isMinimised,
      isOpen,
      startUpload,
      cancelUpload,
      retryUpload,
      dismissJob,
      closePanel,
      toggleMinimised,
    ],
  )

  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>
}
