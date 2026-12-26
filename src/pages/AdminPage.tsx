/**
 * SECURITY NOTE:
 * In API mode (default), `/admin` requires a verified HMAC-signed HttpOnly
 * session cookie plus matching Origin on every `/api/admin/*` request.
 * Mock mode (`VITE_USE_MOCK=true`) has no login and stays in browser memory.
 */

import {
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  Link2,
  Lock,
  LogOut,
  Music,
  Pencil,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '../components/ConfirmDialog.tsx'
import { Equaliser } from '../components/Equaliser.tsx'
import { PlayPauseIcon } from '../components/PlayPauseIcon.tsx'
import { RevealSection } from '../components/RevealSection.tsx'
import { EmptyState, ErrorState } from '../components/StateViews.tsx'
import { useCopyLink } from '../hooks/useCopyLink.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { songKeys, useDeleteSong, useSongs, useSongStats, useUpdateSong } from '../hooks/useSongs.ts'
import { useUploads } from '../hooks/useUploads.ts'
import {
  AdminLoginError,
  getAdminSession,
  loginAdmin,
  logoutAdmin,
} from '../services/apiSongService.ts'
import { isMockMode, songService } from '../services/songService.ts'
import '../styles/admin.css'
import type { Song } from '../types/song.ts'
import { SPRING_SNAPPY } from '../utils/motionPresets.ts'
import {
  MAX_LYRICS_LENGTH,
  formatDuration,
  formatFileSize,
  formatUploadDate,
  nameFromFileName,
  normalizeLyrics,
  validateAudioFile,
  validateCoverFile,
  validateLyrics,
  validateSongName,
} from '../utils/format.ts'

interface FormErrors {
  audio?: string
  title?: string
  lyrics?: string
  cover?: string
}

interface EditState {
  songId: string
  title: string
  description: string
  lyrics: string
  lyricsLoaded: boolean
  lyricsLoading: boolean
  lyricsLoadError: string | null
  lyricsError: string | null
  coverFile: File | null
  removeCover: boolean
  titleError: string | null
  coverError: string | null
}

function useObjectPreview(file: File | null): string | null {
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null)

  useEffect(() => {
    if (!file) {
      return
    }
    let cancelled = false
    const reader = new FileReader()
    reader.onload = () => {
      if (!cancelled && typeof reader.result === 'string') {
        setPreview({ file, url: reader.result })
      }
    }
    reader.readAsDataURL(file)
    return () => {
      cancelled = true
    }
  }, [file])

  return file && preview?.file === file ? preview.url : null
}

const WRONG_PASSWORD_MESSAGES = [
  "Bro you ain't the admin. Just get out of here and do your business. 😂",
  "Nice try, wrong password. This studio door stays shut. 🔒",
  "Nope. Even my drum machine knows that ain't it. 🥁",
  'Still wrong. Maybe just go listen to the tracks instead? 🎧',
] as const

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function AdminLoginScreen({
  configured,
  onSignedIn,
}: {
  configured: boolean
  onSignedIn: () => void
}) {
  const passwordId = useId()
  const prefersReduced = useReducedMotion()
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<'wrong' | 'rate' | 'server' | null>(null)
  const [lockUntilMs, setLockUntilMs] = useState<number | null>(null)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [wrongCount, setWrongCount] = useState(0)
  const [shakeCount, setShakeCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const lockRemainingSeconds =
    lockUntilMs !== null ? Math.max(0, Math.ceil((lockUntilMs - nowMs) / 1000)) : 0
  const isLocked = lockRemainingSeconds > 0

  useEffect(() => {
    if (lockUntilMs === null || lockRemainingSeconds <= 0) {
      return
    }
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNowMs(current)
      if (current >= lockUntilMs) {
        setLockUntilMs(null)
        setErrorKind(null)
        setLoginError(null)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockUntilMs, lockRemainingSeconds])

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isLocked) {
      setShakeCount((prev) => prev + 1)
      return
    }
    if (password.trim().length === 0) {
      setErrorKind('wrong')
      setLoginError('Enter your admin password first.')
      setShakeCount((prev) => prev + 1)
      return
    }
    setLoginError(null)
    setErrorKind(null)
    setIsSubmitting(true)
    try {
      await loginAdmin(password)
      setPassword('')
      setLockUntilMs(null)
      setWrongCount(0)
      onSignedIn()
    } catch (err: unknown) {
      if (err instanceof AdminLoginError) {
        if (err.status === 401) {
          const message = WRONG_PASSWORD_MESSAGES[wrongCount % WRONG_PASSWORD_MESSAGES.length]
          setWrongCount((prev) => prev + 1)
          setErrorKind('wrong')
          setLoginError(message)
          setShakeCount((prev) => prev + 1)
          return
        }
        if (err.status === 429) {
          const waitSeconds = err.retryAfterSeconds > 0 ? err.retryAfterSeconds : 300
          const current = Date.now()
          setNowMs(current)
          setLockUntilMs(current + waitSeconds * 1000)
          setErrorKind('rate')
          setLoginError(null)
          setShakeCount((prev) => prev + 1)
          return
        }
        setErrorKind('server')
        setLoginError(
          err.status >= 500
            ? 'Server hit a snag checking your login. Try again in a moment.'
            : err.message,
        )
        return
      }
      setErrorKind('server')
      setLoginError(err instanceof Error ? err.message : 'Server error while signing in.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="admin-page admin-page--login" aria-labelledby="admin-login-heading">
      <div className="page-header admin-login-header">
        <div>
          <span className="admin-login-marker">Restricted booth</span>
          <h1 id="admin-login-heading" className="admin-login-heading">
            Admin
          </h1>
          <p className="page-header__subtitle">Sign in to upload and manage your songs.</p>
        </div>
      </div>

      {!configured ? (
        <div className="admin-notice" role="alert">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>
            Admin login secrets (`ADMIN_PASSWORD` and `SESSION_SECRET`) are not configured yet on
            this Worker.
          </span>
        </div>
      ) : null}

      <m.form
        key={`login-form-${shakeCount}`}
        className="admin-login-card"
        onSubmit={(e) => void handleLogin(e)}
        noValidate
        initial={false}
        animate={
          shakeCount > 0 && !prefersReduced
            ? { x: [0, -10, 10, -7, 7, -3, 3, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.42, ease: 'easeInOut' }}
      >
        <div className="field">
          <label htmlFor={passwordId} className="field__label">
            Password
          </label>
          <div className="admin-password-wrap">
            <input
              id={passwordId}
              type={showPassword ? 'text' : 'password'}
              className="input admin-password-input"
              autoComplete="current-password"
              value={password}
              disabled={isSubmitting || !configured}
              onChange={(event) => {
                setPassword(event.target.value)
                if (loginError) {
                  setLoginError(null)
                  setErrorKind(null)
                }
              }}
              aria-invalid={loginError ? 'true' : undefined}
            />
            <button
              type="button"
              className="icon-btn admin-password-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              disabled={!configured}
            >
              {showPassword ? (
                <EyeOff size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )}
            </button>
          </div>
          {isLocked ? (
            <p className="field__error admin-login-msg is-rate num" role="alert">
              Too many wrong attempts. Door is locked for {formatCountdown(lockRemainingSeconds)}.
            </p>
          ) : loginError ? (
            <p
              className={
                errorKind === 'rate'
                  ? 'field__error admin-login-msg is-rate'
                  : errorKind === 'server'
                    ? 'field__error admin-login-msg is-server'
                    : 'field__error admin-login-msg'
              }
              role="alert"
            >
              {loginError}
            </p>
          ) : null}
        </div>

        <m.button
          type="submit"
          className="btn btn--primary admin-login-submit"
          disabled={isSubmitting || !configured || isLocked}
          whileTap={{ scale: 0.96 }}
          transition={SPRING_SNAPPY}
        >
          <Lock size={15} aria-hidden="true" />
          <span>
            {isSubmitting ? 'Checking…' : isLocked ? 'Locked' : 'Unlock booth'}
          </span>
        </m.button>
      </m.form>
    </section>
  )
}

function AdminDashboard({ onLogout }: { onLogout?: () => void }) {
  const audioInputId = useId()
  const titleInputId = useId()
  const descInputId = useId()
  const lyricsInputId = useId()
  const coverInputId = useId()

  const audioInputRef = useRef<HTMLInputElement | null>(null)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const editCoverInputRef = useRef<HTMLInputElement | null>(null)
  const editingSongIdRef = useRef<string | null>(null)

  // Mock-only flag: real API must derive visibility from server admin session.
  const { data: songs, isLoading, isError, error, refetch } = useSongs(true)
  const { data: stats } = useSongStats()
  const updateSongMutation = useUpdateSong()
  const deleteSongMutation = useDeleteSong()
  const { startUpload } = useUploads()
  const { currentSong, isPlaying, playSong, syncUpdatedSong, handleDeletedSong } = usePlayer()
  const { copiedId, copyError, copySongLink } = useCopyLink()

  // Upload form state (open by default)
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [titleEdited, setTitleEdited] = useState(false)
  const [description, setDescription] = useState('')
  const [lyrics, setLyrics] = useState('')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [allowDownload, setAllowDownload] = useState(true)
  const [isDragging, setIsDragging] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})

  // Edit / delete state
  const [editing, setEditing] = useState<EditState | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Song | null>(null)

  const coverPreviewUrl = useObjectPreview(coverFile)
  const editCoverPreviewUrl = useObjectPreview(editing?.coverFile ?? null)

  const selectAudioFile = (file: File | null) => {
    const fileError = validateAudioFile(file)
    if (fileError) {
      setAudioFile(null)
      setErrors((prev) => ({ ...prev, audio: fileError }))
      return
    }
    setAudioFile(file)
    setErrors((prev) => ({ ...prev, audio: undefined }))
    if (file && (!titleEdited || title.trim() === '')) {
      setTitle(nameFromFileName(file.name))
      setTitleEdited(false)
      setErrors((prev) => ({ ...prev, title: undefined }))
    }
  }

  const handleAudioChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    if (file) {
      selectAudioFile(file)
    }
    event.target.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const dropped = event.dataTransfer.files?.[0] ?? null
    if (dropped) {
      selectAudioFile(dropped)
    }
  }

  const handleCoverChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    if (!file) {
      return
    }
    const fileError = validateCoverFile(file)
    if (fileError) {
      setErrors((prev) => ({ ...prev, cover: fileError }))
      event.target.value = ''
      return
    }
    setCoverFile(file)
    setErrors((prev) => ({ ...prev, cover: undefined }))
    event.target.value = ''
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors: FormErrors = {
      audio: validateAudioFile(audioFile) ?? undefined,
      title: validateSongName(title) ?? undefined,
      lyrics: validateLyrics(lyrics) ?? undefined,
      cover: validateCoverFile(coverFile) ?? undefined,
    }

    if (nextErrors.audio || nextErrors.title || nextErrors.lyrics || nextErrors.cover || !audioFile) {
      setErrors(nextErrors)
      return
    }

    startUpload({
      title: title.trim(),
      description: description.trim(),
      lyrics: normalizeLyrics(lyrics),
      audioFile,
      coverFile,
      allowDownload,
    })

    setAudioFile(null)
    setTitle('')
    setTitleEdited(false)
    setDescription('')
    setLyrics('')
    setCoverFile(null)
    setAllowDownload(true)
    setErrors({})
  }

  const openEdit = (song: Song) => {
    setActionError(null)
    editingSongIdRef.current = song.id
    setEditing({
      songId: song.id,
      title: song.title,
      description: song.description,
      lyrics: '',
      lyricsLoaded: false,
      lyricsLoading: true,
      lyricsLoadError: null,
      lyricsError: null,
      coverFile: null,
      removeCover: false,
      titleError: null,
      coverError: null,
    })
    void songService
      .get(song.id, { includeHidden: true })
      .then((detail) => {
        if (editingSongIdRef.current !== song.id) {
          return
        }
        setEditing((prev) =>
          prev && prev.songId === song.id
            ? {
                ...prev,
                lyrics: detail?.lyrics ?? '',
                lyricsLoaded: true,
                lyricsLoading: false,
                lyricsLoadError: null,
              }
            : prev,
        )
      })
      .catch(() => {
        if (editingSongIdRef.current !== song.id) {
          return
        }
        setEditing((prev) =>
          prev && prev.songId === song.id
            ? {
                ...prev,
                lyricsLoaded: false,
                lyricsLoading: false,
                lyricsLoadError: 'Could not load existing lyrics. Saving keeps current lyrics.',
              }
            : prev,
        )
      })
  }

  const handleEditCoverChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    if (!file || !editing) {
      return
    }
    const err = validateCoverFile(file)
    if (err) {
      setEditing({ ...editing, coverError: err })
      event.target.value = ''
      return
    }
    setEditing({ ...editing, coverFile: file, removeCover: false, coverError: null })
    event.target.value = ''
  }

  const handleSaveEdit = async () => {
    if (!editing) {
      return
    }
    const titleError = validateSongName(editing.title)
    const lyricsError = editing.lyricsLoaded ? validateLyrics(editing.lyrics) : null
    if (titleError || lyricsError || editing.coverError) {
      setEditing({ ...editing, titleError, lyricsError })
      return
    }
    setActionError(null)
    try {
      const updated = await updateSongMutation.mutateAsync({
        id: editing.songId,
        title: editing.title,
        description: editing.description,
        ...(editing.lyricsLoaded ? { lyrics: normalizeLyrics(editing.lyrics) } : {}),
        coverFile: editing.coverFile,
        removeCover: editing.removeCover,
      })
      syncUpdatedSong(updated)
      editingSongIdRef.current = null
      setEditing(null)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not update song.')
    }
  }

  const handleToggleHidden = async (song: Song) => {
    setActionError(null)
    try {
      const updated = await updateSongMutation.mutateAsync({
        id: song.id,
        hidden: !song.hidden,
      })
      syncUpdatedSong(updated)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not change visibility.')
    }
  }

  const handleToggleDownload = async (song: Song) => {
    setActionError(null)
    try {
      const updated = await updateSongMutation.mutateAsync({
        id: song.id,
        allowDownload: !song.allowDownload,
      })
      syncUpdatedSong(updated)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not update download setting.')
    }
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) {
      return
    }
    const targetId = pendingDelete.id
    setActionError(null)
    try {
      await deleteSongMutation.mutateAsync(targetId)
      handleDeletedSong(targetId)
      if (editing?.songId === targetId) {
        editingSongIdRef.current = null
        setEditing(null)
      }
      setPendingDelete(null)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not delete song.')
    }
  }

  return (
    <section className="admin-page" aria-labelledby="admin-heading">
      <div className="page-header">
        <div>
          <h1 id="admin-heading">Admin</h1>
          <p className="page-header__subtitle">
            Upload WAV or FLAC files, edit details, hide drafts, or remove songs.
          </p>
        </div>
        {onLogout ? (
          <button type="button" className="btn" onClick={onLogout}>
            <LogOut size={15} aria-hidden="true" />
            <span>Log out</span>
          </button>
        ) : null}
      </div>

      {isMockMode ? (
        <div className="admin-notice" role="note">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>
            Mock mode (`VITE_USE_MOCK=true`): this preview has no login and changes stay in this
            browser session.
          </span>
        </div>
      ) : null}

      <section className="admin-section" aria-labelledby="upload-heading">
        <div className="admin-section__head">
          <h2 id="upload-heading">Upload a song</h2>
        </div>

        <form className="upload-form" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor={audioInputId} className="field__label">
              Audio file
            </label>
            <div
              className={[
                'dropzone',
                isDragging ? 'is-dragging' : '',
                errors.audio ? 'is-invalid' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onDragEnter={(event) => {
                event.preventDefault()
                setIsDragging(true)
              }}
              onDragOver={(event) => {
                event.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setIsDragging(false)
                }
              }}
              onDrop={handleDrop}
            >
              <input
                ref={audioInputRef}
                id={audioInputId}
                type="file"
                accept=".wav,.flac,audio/wav,audio/x-wav,audio/wave,audio/flac,audio/x-flac"
                className="visually-hidden"
                onChange={handleAudioChange}
                aria-invalid={Boolean(errors.audio)}
                aria-describedby={errors.audio ? 'audio-error' : undefined}
              />

              {audioFile ? (
                <div className="dropzone__file">
                  <span className="dropzone__icon" aria-hidden="true">
                    <Music size={20} />
                  </span>
                  <span className="dropzone__file-name" title={audioFile.name}>
                    {audioFile.name}
                  </span>
                  <span className="dropzone__meta num">
                    {formatFileSize(audioFile.size)}
                  </span>
                  <div className="cover-picker__actions">
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => audioInputRef.current?.click()}
                    >
                      Replace file
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        setAudioFile(null)
                        setErrors((prev) => ({ ...prev, audio: undefined }))
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <span className="dropzone__icon" aria-hidden="true">
                    <Upload size={20} />
                  </span>
                  <span className="dropzone__title">Drop WAV or FLAC here</span>
                  <span className="dropzone__meta">Lossless audio only (.wav, .flac)</span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => audioInputRef.current?.click()}
                    style={{ marginTop: 'var(--space-xs)' }}
                  >
                    Choose file
                  </button>
                </>
              )}
            </div>
            {errors.audio ? (
              <span id="audio-error" className="field__error" role="alert">
                {errors.audio}
              </span>
            ) : null}
          </div>

          <div className="upload-form__fields">
            <div className="field">
              <label htmlFor={titleInputId} className="field__label">
                Song name
              </label>
              <input
                id={titleInputId}
                type="text"
                className="input"
                value={title}
                onChange={(event) => {
                  const nextValue = event.target.value
                  setTitle(nextValue)
                  setTitleEdited(nextValue.trim() !== '')
                  if (errors.title) {
                    setErrors((prev) => ({ ...prev, title: undefined }))
                  }
                }}
                placeholder="Midnight Harbor (Mix 3)"
                maxLength={120}
                required
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'title-error' : undefined}
              />
              {errors.title ? (
                <span id="title-error" className="field__error" role="alert">
                  {errors.title}
                </span>
              ) : null}
            </div>

            <div className="field">
              <label htmlFor={descInputId} className="field__label">
                Description <span className="field__optional">(optional)</span>
              </label>
              <textarea
                id={descInputId}
                className="textarea"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What changed in this mix, or what feedback you want."
              />
            </div>

            <div className="field">
              <label htmlFor={coverInputId} className="field__label">
                Cover image <span className="field__optional">(optional)</span>
              </label>
              <input
                ref={coverInputRef}
                id={coverInputId}
                type="file"
                accept="image/*"
                className="visually-hidden"
                onChange={handleCoverChange}
              />
              <div className="cover-picker">
                {coverPreviewUrl ? (
                  <img
                    src={coverPreviewUrl}
                    alt="Selected cover preview"
                    className="cover-picker__preview"
                    width={56}
                    height={56}
                  />
                ) : (
                  <span className="cover-picker__placeholder" aria-hidden="true">
                    <ImagePlus size={18} />
                  </span>
                )}
                <div className="cover-picker__actions">
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => coverInputRef.current?.click()}
                  >
                    {coverFile ? 'Change cover' : 'Choose image'}
                  </button>
                  {coverFile ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => {
                        setCoverFile(null)
                        setErrors((prev) => ({ ...prev, cover: undefined }))
                      }}
                    >
                      Use generated
                    </button>
                  ) : null}
                </div>
              </div>
              {errors.cover ? (
                <span className="field__error" role="alert">
                  {errors.cover}
                </span>
              ) : (
                <span className="field__hint">
                  Leave empty to generate placeholder cover art automatically.
                </span>
              )}
            </div>
          </div>

          <div className="field upload-form__full">
            <div className="field__label-row">
              <label htmlFor={lyricsInputId} className="field__label">
                Lyrics <span className="field__optional">(optional)</span>
              </label>
              <span className="field__hint num">
                {lyrics.length.toLocaleString()} / {MAX_LYRICS_LENGTH.toLocaleString()}
              </span>
            </div>
            <textarea
              id={lyricsInputId}
              className="textarea textarea--lyrics"
              rows={5}
              maxLength={MAX_LYRICS_LENGTH}
              value={lyrics}
              onChange={(event) => {
                setLyrics(event.target.value)
                if (errors.lyrics) {
                  setErrors((prev) => ({ ...prev, lyrics: undefined }))
                }
              }}
              placeholder="Paste static lyrics here (Hindi or Roman). Leave empty if instrumental."
              aria-invalid={Boolean(errors.lyrics)}
              aria-describedby={errors.lyrics ? 'lyrics-error' : undefined}
            />
            {errors.lyrics ? (
              <span id="lyrics-error" className="field__error" role="alert">
                {errors.lyrics}
              </span>
            ) : (
              <span className="field__hint">
                Line breaks are preserved as plain text. No HTML or timestamp syncing.
              </span>
            )}
          </div>

          <div className="upload-form__footer">
            <label className="admin-check">
              <input
                type="checkbox"
                checked={allowDownload}
                onChange={(event) => setAllowDownload(event.target.checked)}
              />
              <span>Allow download</span>
            </label>
            <div className="upload-form__submit">
              <span className="upload-form__hint">
                Selected files play in this session once uploaded.
              </span>
              <m.button
                type="submit"
                className="btn btn--primary"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
              >
                <Upload size={15} aria-hidden="true" />
                <span>Send</span>
              </m.button>
            </div>
          </div>
        </form>
      </section>

      <RevealSection>
        <section className="admin-section" aria-labelledby="stats-heading">
        <div className="admin-section__head">
          <h2 id="stats-heading">Listen stats</h2>
          <span className="admin-section__note">
            {isMockMode ? 'Demo data from this browser' : 'Anonymous totals'}
          </span>
        </div>

        <div className="admin-stats-grid" role="region" aria-label="Total listen stats">
          <div className="admin-stat">
            <span className="admin-stat__label">Total plays</span>
            <span className="admin-stat__value num">{stats?.totals.totalPlays ?? 0}</span>
          </div>
          <div className="admin-stat">
            <span className="admin-stat__label">Unique listeners</span>
            <span className="admin-stat__value num">{stats?.totals.uniqueListeners ?? 0}</span>
          </div>
          <div className="admin-stat">
            <span className="admin-stat__label">Full listens</span>
            <span className="admin-stat__value num">{stats?.totals.fullListens ?? 0}</span>
          </div>
          <div className="admin-stat">
            <span className="admin-stat__label">Average heard</span>
            <span className="admin-stat__value num">{stats?.totals.avgPercentHeard ?? 0}%</span>
          </div>
        </div>

        <p className="field__hint">
          A play counts after 30 seconds or half the song, whichever is shorter. A full listen
          requires at least 90% actually played; seeking forward does not count.
        </p>
        </section>
      </RevealSection>

      <RevealSection>
        <section className="admin-section" aria-labelledby="manage-heading">
        <div className="admin-section__head">
          <h2 id="manage-heading">Uploaded songs</h2>
          {songs ? (
            <span className="admin-section__count num">
              {songs.length} {songs.length === 1 ? 'song' : 'songs'}
            </span>
          ) : null}
        </div>

        {actionError ? (
          <p className="field__error" role="alert">
            {actionError}
          </p>
        ) : null}
        {copyError ? (
          <p className="field__error" role="alert">
            {copyError}
          </p>
        ) : null}

        {isLoading ? (
          <div className="admin-list-skeleton" role="status" aria-label="Loading uploaded songs">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="admin-row-skeleton">
                <div className="skeleton admin-row-skeleton__cover" />
                <div className="admin-row-skeleton__text">
                  <div className="skeleton admin-row-skeleton__title" />
                  <div className="skeleton admin-row-skeleton__meta" />
                </div>
              </div>
            ))}
            <span className="visually-hidden">Loading uploaded songs…</span>
          </div>
        ) : null}

        {isError ? (
          <ErrorState
            description={error instanceof Error ? error.message : 'Failed to load songs.'}
            onRetry={() => void refetch()}
          />
        ) : null}

        {!isLoading && !isError && (!songs || songs.length === 0) ? (
          <EmptyState
            title="No songs yet"
            description="Use the form above to upload your first WAV or FLAC file."
          />
        ) : null}

        {!isLoading && !isError && songs && songs.length > 0 ? (
          <ul className="admin-list">
            {songs.map((song) => {
              const isEditing = editing?.songId === song.id
              const isCurrent = currentSong?.id === song.id
              const showPause = isCurrent && isPlaying
              const isCopied = copiedId === song.id
              const songStats = stats?.bySongId[song.id]
              const plays = songStats?.totalPlays ?? 0
              const listeners = songStats?.uniqueListeners ?? 0
              const full = songStats?.fullListens ?? 0
              const avgPct = songStats?.avgPercentHeard ?? 0

              return (
                <li key={song.id} className="admin-row">
                  <div className="admin-row__main">
                    <div className="admin-row__identity">
                      <img
                        src={song.coverUrl}
                        alt={`Cover for ${song.title}`}
                        className="admin-row__cover"
                        loading="lazy"
                        decoding="async"
                        width={48}
                        height={48}
                      />
                      <div className="admin-row__info">
                        <div className="admin-row__title-line">
                          {isCurrent ? <Equaliser playing={isPlaying} /> : null}
                          <Link
                            to={`/song/${encodeURIComponent(song.id)}`}
                            className="admin-row__title"
                          >
                            {song.title}
                          </Link>
                          {song.hidden ? <span className="admin-row__tag">Hidden</span> : null}
                          {!song.allowDownload ? (
                            <span className="admin-row__tag">No download</span>
                          ) : null}
                        </div>
                        <div className="admin-row__meta num">
                          <time dateTime={song.uploadedAt}>
                            {formatUploadDate(song.uploadedAt)}
                          </time>
                          <span>{song.audioFormat}</span>
                          <span>{formatFileSize(song.fileSizeBytes)}</span>
                          {song.durationSeconds > 0 ? (
                            <span>{formatDuration(song.durationSeconds)}</span>
                          ) : null}
                        </div>
                        <div className="admin-row__stats num">
                          <span>
                            {plays} {plays === 1 ? 'play' : 'plays'}
                          </span>
                          <span>
                            {listeners} {listeners === 1 ? 'listener' : 'listeners'}
                          </span>
                          <span>{full} full</span>
                          <span>{avgPct}% avg</span>
                        </div>
                      </div>
                    </div>

                    <div className="admin-row__actions">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={song.allowDownload}
                        className={
                          song.allowDownload
                            ? 'admin-toggle is-on'
                            : 'admin-toggle'
                        }
                        onClick={() => void handleToggleDownload(song)}
                        disabled={updateSongMutation.isPending}
                        aria-label={`Allow download for ${song.title}`}
                        title={
                          song.allowDownload
                            ? 'Download allowed (click to disable)'
                            : 'Download disabled (click to allow)'
                        }
                      >
                        <span className="admin-toggle__track" aria-hidden="true">
                          <span className="admin-toggle__thumb" />
                        </span>
                        <span className="admin-toggle__label">Allow download</span>
                      </button>
                      <m.button
                        type="button"
                        className="icon-btn icon-btn--outlined"
                        onClick={() => playSong(song, songs)}
                        aria-label={showPause ? `Pause ${song.title}` : `Play ${song.title}`}
                        title={showPause ? 'Pause' : 'Play'}
                        whileTap={{ scale: 0.9 }}
                        transition={SPRING_SNAPPY}
                      >
                        <PlayPauseIcon isPlaying={showPause} size={15} />
                      </m.button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--outlined"
                        onClick={() => {
                          if (isEditing) {
                            editingSongIdRef.current = null
                            setEditing(null)
                          } else {
                            openEdit(song)
                          }
                        }}
                        aria-expanded={isEditing}
                        aria-label={`Edit ${song.title}`}
                        title="Edit"
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--outlined"
                        onClick={() => void handleToggleHidden(song)}
                        disabled={updateSongMutation.isPending}
                        aria-label={song.hidden ? `Show ${song.title} on Songs page` : `Hide ${song.title} from Songs page`}
                        title={song.hidden ? 'Show on Songs page' : 'Hide from Songs page'}
                      >
                        {song.hidden ? (
                          <Eye size={15} aria-hidden="true" />
                        ) : (
                          <EyeOff size={15} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--outlined"
                        onClick={() => void copySongLink(song.id)}
                        aria-label={`Copy link for ${song.title}`}
                        title={isCopied ? 'Copied' : 'Copy link'}
                      >
                        {isCopied ? (
                          <Check size={15} aria-hidden="true" />
                        ) : (
                          <Link2 size={15} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--outlined icon-btn--danger"
                        onClick={() => setPendingDelete(song)}
                        aria-label={`Delete ${song.title}`}
                        title="Delete"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isEditing && editing ? (
                    <div className="admin-row__edit">
                      <div className="field">
                        <label htmlFor={`edit-title-${song.id}`} className="field__label">
                          Song name
                        </label>
                        <input
                          id={`edit-title-${song.id}`}
                          type="text"
                          className="input"
                          value={editing.title}
                          onChange={(event) =>
                            setEditing({
                              ...editing,
                              title: event.target.value,
                              titleError: null,
                            })
                          }
                          aria-invalid={Boolean(editing.titleError)}
                        />
                        {editing.titleError ? (
                          <span className="field__error" role="alert">
                            {editing.titleError}
                          </span>
                        ) : null}
                      </div>

                      <div className="field">
                        <label htmlFor={`edit-desc-${song.id}`} className="field__label">
                          Description <span className="field__optional">(optional)</span>
                        </label>
                        <textarea
                          id={`edit-desc-${song.id}`}
                          className="textarea"
                          value={editing.description}
                          onChange={(event) =>
                            setEditing({ ...editing, description: event.target.value })
                          }
                        />
                      </div>

                      <div className="field">
                        <div className="field__label-row">
                          <label htmlFor={`edit-lyrics-${song.id}`} className="field__label">
                            Lyrics <span className="field__optional">(optional)</span>
                          </label>
                          <div className="admin-lyrics-tools">
                            {editing.lyricsLoaded && editing.lyrics.length > 0 ? (
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm"
                                onClick={() =>
                                  setEditing({ ...editing, lyrics: '', lyricsError: null })
                                }
                              >
                                Clear lyrics
                              </button>
                            ) : null}
                            <span className="field__hint num">
                              {editing.lyrics.length.toLocaleString()} /{' '}
                              {MAX_LYRICS_LENGTH.toLocaleString()}
                            </span>
                          </div>
                        </div>
                        <textarea
                          id={`edit-lyrics-${song.id}`}
                          className="textarea textarea--lyrics"
                          rows={6}
                          maxLength={MAX_LYRICS_LENGTH}
                          disabled={editing.lyricsLoading || Boolean(editing.lyricsLoadError)}
                          placeholder={
                            editing.lyricsLoading
                              ? 'Loading lyrics…'
                              : 'Paste static lyrics here (Hindi or Roman). Leave empty to remove.'
                          }
                          value={editing.lyrics}
                          onChange={(event) =>
                            setEditing({
                              ...editing,
                              lyrics: event.target.value,
                              lyricsError: null,
                            })
                          }
                          aria-invalid={Boolean(editing.lyricsError)}
                        />
                        {editing.lyricsLoadError ? (
                          <span className="field__hint" role="status">
                            {editing.lyricsLoadError}
                          </span>
                        ) : null}
                        {editing.lyricsError ? (
                          <span className="field__error" role="alert">
                            {editing.lyricsError}
                          </span>
                        ) : null}
                      </div>

                      <div className="field">
                        <span className="field__label">
                          Cover image <span className="field__optional">(optional)</span>
                        </span>
                        <input
                          ref={editCoverInputRef}
                          type="file"
                          accept="image/*"
                          className="visually-hidden"
                          onChange={handleEditCoverChange}
                        />
                        <div className="cover-picker">
                          {editCoverPreviewUrl ? (
                            <img
                              src={editCoverPreviewUrl}
                              alt="New cover preview"
                              className="cover-picker__preview"
                              width={56}
                              height={56}
                            />
                          ) : (
                            <img
                              src={song.coverUrl}
                              alt={`Current cover for ${song.title}`}
                              className="cover-picker__preview"
                              width={56}
                              height={56}
                            />
                          )}
                          <div className="cover-picker__actions">
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => editCoverInputRef.current?.click()}
                            >
                              Replace cover
                            </button>
                            {(song.hasCustomCover || editing.coverFile) && !editing.removeCover ? (
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm"
                                onClick={() =>
                                  setEditing({
                                    ...editing,
                                    coverFile: null,
                                    removeCover: true,
                                    coverError: null,
                                  })
                                }
                              >
                                Reset to generated
                              </button>
                            ) : null}
                          </div>
                        </div>
                        {editing.coverError ? (
                          <span className="field__error" role="alert">
                            {editing.coverError}
                          </span>
                        ) : null}
                      </div>

                      <div className="admin-row__edit-actions">
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          disabled={updateSongMutation.isPending || editing.lyricsLoading}
                          onClick={() => void handleSaveEdit()}
                        >
                          {updateSongMutation.isPending ? 'Saving…' : 'Save changes'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm"
                          disabled={updateSongMutation.isPending}
                          onClick={() => {
                            editingSongIdRef.current = null
                            setEditing(null)
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
        </section>
      </RevealSection>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete song?"
        description={
          pendingDelete
            ? isMockMode
              ? `This removes "${pendingDelete.title}" from this session. You cannot undo this action.`
              : `This permanently deletes "${pendingDelete.title}" and its stored audio and cover files. You cannot undo this action.`
            : ''
        }
        confirmLabel="Delete song"
        isBusy={deleteSongMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  )
}

export default function AdminPage() {
  const queryClient = useQueryClient()
  const [authState, setAuthState] = useState<'checking' | 'signed-out' | 'authenticated'>(
    isMockMode ? 'authenticated' : 'checking',
  )
  const [configured, setConfigured] = useState(true)

  useEffect(() => {
    if (isMockMode) {
      return
    }
    let cancelled = false
    void getAdminSession().then((status) => {
      if (cancelled) {
        return
      }
      setConfigured(status.configured)
      setAuthState(status.authenticated ? 'authenticated' : 'signed-out')
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (isMockMode) {
    return <AdminDashboard />
  }

  if (authState === 'checking') {
    return (
      <section className="admin-page" aria-labelledby="admin-loading-heading">
        <div className="page-header">
          <div>
            <h1 id="admin-loading-heading">Admin</h1>
            <p className="page-header__subtitle">Checking session…</p>
          </div>
        </div>
      </section>
    )
  }

  if (authState !== 'authenticated') {
    return (
      <AdminLoginScreen
        configured={configured}
        onSignedIn={() => {
          setAuthState('authenticated')
          void queryClient.invalidateQueries({ queryKey: songKeys.all })
        }}
      />
    )
  }

  return (
    <AdminDashboard
      onLogout={() => {
        void logoutAdmin().finally(() => {
          setAuthState('signed-out')
          queryClient.removeQueries({ queryKey: songKeys.list(true) })
          void queryClient.invalidateQueries({ queryKey: songKeys.all })
        })
      }}
    />
  )
}
