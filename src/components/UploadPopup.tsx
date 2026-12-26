import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  X,
} from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Link } from 'react-router-dom'
import { useUploads } from '../hooks/useUploads.ts'
import { EASE_OUT_FAST, SPRING_GENTLE, SPRING_SNAPPY } from '../utils/motionPresets.ts'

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
    <AnimatePresence>
      {isOpen && jobs.length > 0 ? (
        <m.aside
          key="upload-popup"
          className={isMinimised ? 'upload-popup is-minimised' : 'upload-popup'}
          aria-label="Uploads"
          initial={{ opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 18, scale: 0.96 }}
          transition={SPRING_SNAPPY}
        >
          <div className="upload-popup__header">
            <span className="upload-popup__heading">{heading}</span>
            <div className="upload-popup__header-actions">
              <m.button
                type="button"
                className="icon-btn upload-popup__icon-btn"
                onClick={toggleMinimised}
                aria-expanded={!isMinimised}
                aria-label={isMinimised ? 'Expand uploads panel' : 'Minimise uploads panel'}
                title={isMinimised ? 'Expand' : 'Minimise'}
                whileTap={{ scale: 0.9 }}
                transition={SPRING_SNAPPY}
              >
                {isMinimised ? (
                  <ChevronUp size={16} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} aria-hidden="true" />
                )}
              </m.button>
              <m.button
                type="button"
                className="icon-btn upload-popup__icon-btn"
                onClick={closePanel}
                aria-label={activeCount > 0 ? 'Minimise uploads panel' : 'Close uploads panel'}
                title={activeCount > 0 ? 'Minimise while uploading' : 'Close'}
                whileTap={{ scale: 0.9 }}
                transition={SPRING_SNAPPY}
              >
                <X size={16} aria-hidden="true" />
              </m.button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {!isMinimised ? (
              <m.ul
                key="upload-list"
                className="upload-popup__list"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={EASE_OUT_FAST}
              >
                <AnimatePresence initial={false}>
                  {jobs.map((job) => (
                    <m.li
                      key={job.id}
                      layout
                      className="upload-item"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={EASE_OUT_FAST}
                    >
                      <div className="upload-item__top">
                        <span className="upload-item__name" title={job.fileName}>
                          {job.fileName}
                        </span>
                        <div className="upload-item__actions">
                          {job.status === 'uploading' ? (
                            <>
                              <span className="upload-item__percent num">{job.progress}%</span>
                              <m.button
                                type="button"
                                className="icon-btn upload-item__btn"
                                onClick={() => cancelUpload(job.id)}
                                aria-label={`Cancel upload for ${job.fileName}`}
                                title="Cancel"
                                whileTap={{ scale: 0.88 }}
                              >
                                <X size={14} aria-hidden="true" />
                              </m.button>
                            </>
                          ) : null}

                          {job.status === 'error' || job.status === 'cancelled' ? (
                            <>
                              <m.button
                                type="button"
                                className="icon-btn upload-item__btn"
                                onClick={() => retryUpload(job.id)}
                                aria-label={`Retry upload for ${job.fileName}`}
                                title="Retry"
                                whileTap={{ scale: 0.88 }}
                              >
                                <RotateCcw size={14} aria-hidden="true" />
                              </m.button>
                              <m.button
                                type="button"
                                className="icon-btn upload-item__btn"
                                onClick={() => dismissJob(job.id)}
                                aria-label={`Remove ${job.fileName} from uploads`}
                                title="Dismiss"
                                whileTap={{ scale: 0.88 }}
                              >
                                <X size={14} aria-hidden="true" />
                              </m.button>
                            </>
                          ) : null}

                          {job.status === 'success' ? (
                            <>
                              <span className="upload-item__success-icon" aria-label="Uploaded">
                                <CheckCircle2 size={16} aria-hidden="true" />
                              </span>
                              <m.button
                                type="button"
                                className="icon-btn upload-item__btn"
                                onClick={() => dismissJob(job.id)}
                                aria-label={`Remove ${job.fileName} from uploads`}
                                title="Dismiss"
                                whileTap={{ scale: 0.88 }}
                              >
                                <X size={14} aria-hidden="true" />
                              </m.button>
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
                          <m.div
                            className="upload-progress__fill"
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: job.progress / 100 }}
                            transition={SPRING_GENTLE}
                          />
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
                    </m.li>
                  ))}
                </AnimatePresence>
              </m.ul>
            ) : null}
          </AnimatePresence>
        </m.aside>
      ) : null}
    </AnimatePresence>
  )
}
