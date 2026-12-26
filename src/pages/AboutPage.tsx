import { ArrowUpRight } from 'lucide-react'
import * as m from 'motion/react-m'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Equaliser } from '../components/Equaliser.tsx'
import { PlayPauseIcon } from '../components/PlayPauseIcon.tsx'
import { SOCIAL_LINKS } from '../config/links.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSongs } from '../hooks/useSongs.ts'
import { EASE_OUT_MED, SPRING_SNAPPY } from '../utils/motionPresets.ts'

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="about-row__icon">
      <defs>
        <radialGradient id="srw-ig-grad" cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#fdf497" />
          <stop offset="5%" stopColor="#fdf497" />
          <stop offset="45%" stopColor="#fd5949" />
          <stop offset="60%" stopColor="#d6249f" />
          <stop offset="90%" stopColor="#285aeb" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="6.2" fill="url(#srw-ig-grad)" />
      <rect
        x="4.6"
        y="4.6"
        width="14.8"
        height="14.8"
        rx="4.2"
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.9"
      />
      <circle cx="12" cy="12" r="3.6" fill="none" stroke="#ffffff" strokeWidth="1.9" />
      <circle cx="16.5" cy="7.5" r="1.1" fill="#ffffff" />
    </svg>
  )
}

function YouTubeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="about-row__icon">
      <path
        d="M23.2 7.2a3 3 0 0 0-2.1-2.1C19.2 4.6 12 4.6 12 4.6s-7.2 0-9.1.5A3 3 0 0 0 .8 7.2 31.3 31.3 0 0 0 .3 12a31.3 31.3 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 9.1.5 9.1.5s7.2 0 9.1-.5a3 3 0 0 0 2.1-2.1 31.3 31.3 0 0 0 .5-4.8 31.3 31.3 0 0 0-.5-4.8Z"
        fill="#ff0000"
      />
      <path d="M9.7 15.1V8.9l6 3.1-6 3.1Z" fill="#ffffff" />
    </svg>
  )
}

const revealProps = (delay: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { ...EASE_OUT_MED, delay },
})

export function AboutPage() {
  const [photoFailed, setPhotoFailed] = useState(false)
  const { data: songs } = useSongs(false)
  const { currentSong, isPlaying, playSong } = usePlayer()

  const orderedSongs = useMemo(() => {
    if (!songs) {
      return []
    }
    return [...songs].sort(
      (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(),
    )
  }, [songs])

  const latestSong = orderedSongs[0] ?? null
  const isLatestCurrent = latestSong !== null && currentSong?.id === latestSong.id
  const isLatestPlaying = isLatestCurrent && isPlaying

  return (
    <section className="about-page" aria-labelledby="about-heading">
      <div className="about-layout">
        <header className="about-hero">
          <m.p className="about-kicker" {...revealProps(0)}>
            Hey, this is me,
          </m.p>
          <m.h1 id="about-heading" className="about-title" {...revealProps(0.06)}>
            TABAHI ON THE BEAT
          </m.h1>
        </header>

        <div className="about-left">
          <m.div className="about-story" {...revealProps(0.12)}>
            <p className="about-lead">
              I make music. Earlier I used to send every new track to friends on WhatsApp, and it
              kept filling up their phones. So I built my own spot. You get a link, press play, and
              tell me what you think.
            </p>
            <p className="about-note">Only I upload here, and every song is mine.</p>
          </m.div>

          <m.nav className="about-links" aria-label="Social links" {...revealProps(0.18)}>
            <a
              href={SOCIAL_LINKS.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="about-row"
            >
              <span className="about-row__left">
                <InstagramIcon />
                <span className="about-row__name">Instagram</span>
              </span>
              <ArrowUpRight size={22} className="about-row__arrow" aria-hidden="true" />
            </a>

            <a
              href={SOCIAL_LINKS.youtube}
              target="_blank"
              rel="noopener noreferrer"
              className="about-row"
            >
              <span className="about-row__left">
                <YouTubeIcon />
                <span className="about-row__name">YouTube</span>
              </span>
              <ArrowUpRight size={22} className="about-row__arrow" aria-hidden="true" />
            </a>
          </m.nav>

          {latestSong ? (
            <m.div className="about-drop" aria-label="Latest drop" {...revealProps(0.24)}>
              <span className="about-drop__label">Latest drop</span>
              <div className="about-drop__row">
                <Link
                  to={`/song/${encodeURIComponent(latestSong.id)}`}
                  className="about-drop__link"
                >
                  <img
                    src={latestSong.coverUrl}
                    alt={`Cover art for ${latestSong.title}`}
                    className="about-drop__cover"
                    loading="lazy"
                    decoding="async"
                    width={56}
                    height={56}
                  />
                  <span className="about-drop__meta">
                    {isLatestCurrent ? <Equaliser playing={isLatestPlaying} /> : null}
                    <span className="about-drop__title" title={latestSong.title}>
                      {latestSong.title}
                    </span>
                  </span>
                </Link>

                <m.button
                  type="button"
                  className="about-drop__play"
                  onClick={() => playSong(latestSong, orderedSongs)}
                  aria-label={
                    isLatestPlaying ? `Pause ${latestSong.title}` : `Play ${latestSong.title}`
                  }
                  aria-pressed={isLatestPlaying}
                  whileTap={{ scale: 0.9 }}
                  whileHover={{ scale: 1.06 }}
                  transition={SPRING_SNAPPY}
                >
                  <PlayPauseIcon isPlaying={isLatestPlaying} size={17} />
                </m.button>
              </div>
            </m.div>
          ) : null}
        </div>

        <m.figure className="about-portrait" {...revealProps(0.1)}>
          <div className="about-portrait__glow" aria-hidden="true" />
          <div className="about-portrait__frame">
            {photoFailed ? (
              <div className="about-portrait__placeholder" aria-label="Artist portrait placeholder">
                <svg viewBox="0 0 120 120" width="96" height="96" fill="none" aria-hidden="true">
                  <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="1.25" opacity="0.45" />
                  <circle cx="60" cy="60" r="28" stroke="currentColor" strokeWidth="1.25" opacity="0.3" />
                  <circle cx="60" cy="60" r="7" fill="currentColor" opacity="0.5" />
                </svg>
              </div>
            ) : (
              <img
                src="/artist.jpg"
                alt="Tabahi on the beat"
                className="about-portrait__img"
                decoding="async"
                fetchPriority="high"
                onError={() => setPhotoFailed(true)}
              />
            )}
          </div>
        </m.figure>
      </div>
    </section>
  )
}
