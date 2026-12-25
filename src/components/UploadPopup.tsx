import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  X,
} from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useUploads } from '../hooks/useUploads.ts'

export function UploadPopup() {
  const {
    jobs,
    isMinimised,
    isOpen,
    cancelUpload,
    retryUpload,
    dismissJob,
    closePanel,
    toggleMinimised,
  } = useUploads()

  if (!isOpen || jobs.length === 0) {
    return null
  }

  const activeCount = jobs.filter((job) => job.status === 'uploading').length
  const successCount = jobs.filter((job) => job.status === 'success').length

  let heading: string
  if (activeCount > 0) {
    heading = activeCount === 1 ? 'Uploading 1 item' : `Uploading ${activeCount} items`
  } else if (successCount === jobs.length) {
    heading = successCount === 1 ? '1 upload complete' : `${successCount} uploads complete`
  } else {
    heading = 'Uploads finished'
  }

  return (
    <aside
      className={isMinimised ? 'upload-popup is-minimised' : 'upload-popup'}
      aria-label="Uploads"
    >
      <div className="upload-popup__header">
        <span className="upload-popup__heading">{heading}</span>
        <div className="upload-popup__header-actions">
          <button
            type="button"
            className="icon-btn upload-popup__icon-btn"
            onClick={toggleMinimised}
            aria-expanded={!isMinimised}
            aria-label={isMinimised ? 'Expand uploads panel' : 'Minimise uploads panel'}
            title={isMinimised ? 'Expand' : 'Minimise'}
          >
            {isMinimised ? (
              <ChevronUp size={16} aria-hidden="true" />
            ) : (
              <ChevronDown size={16} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="icon-btn upload-popup__icon-btn"
            onClick={closePanel}
            aria-label={activeCount > 0 ? 'Minimise uploads panel' : 'Close uploads panel'}
            title={activeCount > 0 ? 'Minimise while uploading' : 'Close'}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {!isMinimised ? (
        <ul className="upload-popup__list">
          {jobs.map((job) => {
            const barStyle = {
              '--upload-progress': String(job.progress / 100),
            } as CSSProperties

            return (
              <li key={job.id} className="upload-item">
                <div className="upload-item__top">
                  <span className="upload-item__name" title={job.fileName}>
                    {job.fileName}
                  </span>
                  <div className="upload-item__actions">
                    {job.status === 'uploading' ? (
                      <>
                        <span className="upload-item__percent num">{job.progress}%</span>
                        <button
                          type="button"
                          className="icon-btn upload-item__btn"
                          onClick={() => cancelUpload(job.id)}
                          aria-label={`Cancel upload for ${job.fileName}`}
                          title="Cancel"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}

                    {job.status === 'error' || job.status === 'cancelled' ? (
                      <>
                        <button
                          type="button"
                          className="icon-btn upload-item__btn"
                          onClick={() => retryUpload(job.id)}
                          aria-label={`Retry upload for ${job.fileName}`}
                          title="Retry"
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn upload-item__btn"
                          onClick={() => dismissJob(job.id)}
                          aria-label={`Remove ${job.fileName} from uploads`}
                          title="Dismiss"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}

                    {job.status === 'success' ? (
                      <>
                        <span className="upload-item__success-icon" aria-label="Uploaded">
                          <CheckCircle2 size={16} aria-hidden="true" />
                        </span>
                        <button
                          type="button"
                          className="icon-btn upload-item__btn"
                          onClick={() => dismissJob(job.id)}
                          aria-label={`Remove ${job.fileName} from uploads`}
                          title="Dismiss"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {job.status === 'uploading' ? (
                  <div
                    className="upload-progress"
                    role="progressbar"
                    aria-label={`Upload progress for ${job.fileName}`}
                    aria-valuenow={job.progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className="upload-progress__fill" style={barStyle} />
                  </div>
                ) : null}

                {job.status === 'success' ? (
                  <div className="upload-item__status upload-item__status--success">
                    <span>Uploaded</span>
                    {job.songId ? (
                      <Link
                        to={`/song/${encodeURIComponent(job.songId)}`}
                        className="upload-item__link"
                      >
                        Open song
                      </Link>
                    ) : null}
                  </div>
                ) : null}

                {job.status === 'error' || job.status === 'cancelled' ? (
                  <div className="upload-item__status upload-item__status--error" role="alert">
                    <AlertCircle size={13} aria-hidden="true" />
                    <span>{job.error ?? 'Upload stopped'}</span>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </aside>
  )
}
