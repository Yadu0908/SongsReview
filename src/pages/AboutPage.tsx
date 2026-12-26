import { ArrowUpRight } from 'lucide-react'
import { useReducedMotion, useScroll, useTransform } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CoverImage } from '../components/CoverImage.tsx'
import { Marquee } from '../components/Marquee.tsx'
import { PlayPauseIcon } from '../components/PlayPauseIcon.tsx'
import { RevealSection } from '../components/RevealSection.tsx'
import { SpinningVinyl } from '../components/SpinningVinyl.tsx'
import { SOCIAL_LINKS } from '../config/links.ts'
import { usePlayer } from '../hooks/usePlayer.ts'
import { useSongs } from '../hooks/useSongs.ts'
import {
  EASE_OUT_MED,
  SPRING_SNAPPY,
  STAGGER_STEP,
  VIEWPORT_ONCE,
} from '../utils/motionPresets.ts'

const TITLE_LETTERS = ['T', 'A', 'B', 'A', 'H', 'I'] as const

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" className="poster-row__icon">
      <defs>
        <radialGradient id="srw-ig-poster" cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#fdf497" />
          <stop offset="5%" stopColor="#fdf497" />
          <stop offset="45%" stopColor="#fd5949" />
          <stop offset="60%" stopColor="#d6249f" />
          <stop offset="90%" stopColor="#285aeb" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="6.2" fill="url(#srw-ig-poster)" />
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
    <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" className="poster-row__icon">
      <path
        d="M23.2 7.2a3 3 0 0 0-2.1-2.1C19.2 4.6 12 4.6 12 4.6s-7.2 0-9.1.5A3 3 0 0 0 .8 7.2 31.3 31.3 0 0 0 .3 12a31.3 31.3 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 9.1.5 9.1.5s7.2 0 9.1-.5a3 3 0 0 0 2.1-2.1 31.3 31.3 0 0 0 .5-4.8 31.3 31.3 0 0 0-.5-4.8Z"
        fill="#ff0000"
      />
      <path d="M9.7 15.1V8.9l6 3.1-6 3.1Z" fill="#ffffff" />
    </svg>
  )
}

export function AboutPage() {
  const heroRef = useRef<HTMLElement | null>(null)
  const [cutoutState, setCutoutState] = useState<'loading' | 'ready' | 'missing'>('loading')
  const [isMobileHero, setIsMobileHero] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 56rem)').matches : false,
  )
  const prefersReduced = useReducedMotion()
  const { data: songs } = useSongs(false)
  const { currentSong, isPlaying, isBuffering, playSong } = usePlayer()

  useEffect(() => {
    const media = window.matchMedia('(max-width: 56rem)')
    const onChange = () => setIsMobileHero(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  })
  const photoParallaxY = useTransform(
    scrollYProgress,
    [0, 1],
    prefersReduced ? ['0%', '0%'] : isMobileHero ? ['0%', '6%'] : ['0%', '14%'],
  )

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
    <div className="poster-page">
      {/* Full-viewport always-dark hero */}
      <section
        id="about-hero"
        ref={heroRef}
        className="poster-hero"
        aria-labelledby="about-heading"
      >
        <div className="poster-hero__media">
          <div className="poster-hero__photo-frame">
            <m.img
              src="/artist.jpg"
              alt="Tabahi on the beat"
              className="poster-hero__photo"
              style={{ y: photoParallaxY }}
              decoding="async"
              fetchPriority="high"
            />
          </div>
        </div>

        <div className="poster-hero__scrim" aria-hidden="true" />

        <div className="poster-hero__content">
          <m.p
            className="poster-marker"
            initial={prefersReduced ? false : { opacity: 0, rotate: -9, y: -10 }}
            animate={{ opacity: 1, rotate: -4, y: 0 }}
            transition={EASE_OUT_MED}
          >
            Hey, this is me,
          </m.p>

          <h1 id="about-heading" className="poster-title" aria-label="Tabahi on the beat">
            <span className="poster-title__word" aria-hidden="true">
              {TITLE_LETTERS.map((letter, idx) => (
                <m.span
                  key={`${letter}-${idx}`}
                  className="poster-title__letter"
                  initial={
                    prefersReduced
                      ? false
                      : { opacity: 0, y: 40, scale: 1.1 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{
                    ...SPRING_SNAPPY,
                    delay: idx * STAGGER_STEP,
                  }}
                >
                  {letter}
                </m.span>
              ))}
            </span>
            <m.span
              className="poster-title__outline"
              aria-hidden="true"
              initial={prefersReduced ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...EASE_OUT_MED, delay: TITLE_LETTERS.length * STAGGER_STEP }}
            >
              ON THE BEAT
            </m.span>
          </h1>
        </div>

        {/* Optional transparent cutout layered above TABAHI when public/artist-cutout.png exists */}
        {cutoutState !== 'missing' ? (
          <div className="poster-hero__cutout-wrap" aria-hidden="true">
            <m.img
              src="/artist-cutout.png"
              alt=""
              className={
                cutoutState === 'ready' ? 'poster-hero__cutout is-ready' : 'poster-hero__cutout'
              }
              style={{ y: photoParallaxY }}
              onLoad={() => setCutoutState('ready')}
              onError={() => setCutoutState('missing')}
            />
          </div>
        ) : null}
      </section>

      {/* Tilted acid-lime marquee strip reacting gently to scroll velocity */}
      <Marquee
        text="TABAHI ON THE BEAT ✦"
        wrapClassName="poster-marquee-wrap"
        trackClassName="poster-marquee"
        trackInnerClassName="poster-marquee__track"
        itemClassName="poster-marquee__item"
        baseSpeedPct={2.27}
        reactToScroll
      />

      {/* Story + social rows + latest drop vinyl block */}
      <div className="poster-body">
        <section className="poster-story" aria-label="About">
          <m.p
            className="poster-story__lead"
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_ONCE}
            transition={EASE_OUT_MED}
          >
            I make music. Earlier I used to send every new track to friends on WhatsApp, and it kept
            filling up their phones. So I built my own spot. You get a link, press play, and tell
            me what you think.
          </m.p>
          <m.p
            className="poster-story__note"
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_ONCE}
            transition={{ ...EASE_OUT_MED, delay: STAGGER_STEP * 2 }}
          >
            Only I upload here, and every song is mine.
          </m.p>
        </section>

        <nav className="poster-links" aria-label="Social links">
          <m.a
            href={SOCIAL_LINKS.instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="poster-row"
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_ONCE}
            transition={EASE_OUT_MED}
          >
            <span className="poster-row__fill" aria-hidden="true" />
            <span className="poster-row__left">
              <InstagramIcon />
              <span className="poster-row__name">INSTAGRAM</span>
            </span>
            <ArrowUpRight size={36} className="poster-row__arrow" aria-hidden="true" />
          </m.a>

          <m.a
            href={SOCIAL_LINKS.youtube}
            target="_blank"
            rel="noopener noreferrer"
            className="poster-row"
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_ONCE}
            transition={{ ...EASE_OUT_MED, delay: STAGGER_STEP * 1.5 }}
          >
            <span className="poster-row__fill" aria-hidden="true" />
            <span className="poster-row__left">
              <YouTubeIcon />
              <span className="poster-row__name">YOUTUBE</span>
            </span>
            <ArrowUpRight size={36} className="poster-row__arrow" aria-hidden="true" />
          </m.a>
        </nav>

        {latestSong ? (
          <RevealSection>
            <section className="poster-drop" aria-label="Latest drop">
              <div className="poster-vinyl-stage">
                <Link
                  to={`/song/${encodeURIComponent(latestSong.id)}`}
                  className="poster-vinyl-sleeve"
                  aria-label={`Open ${latestSong.title}`}
                >
                  <CoverImage
                    src={latestSong.coverUrl}
                    alt={`Cover art for ${latestSong.title}`}
                    className="poster-vinyl-sleeve__img"
                    loading="lazy"
                    decoding="async"
                    width={240}
                    height={240}
                  />
                </Link>
                <SpinningVinyl spinning={isLatestPlaying} className="poster-vinyl">
                  <img src={latestSong.coverUrl} alt="" className="poster-vinyl__label" />
                  <span className="poster-vinyl__hole" />
                </SpinningVinyl>
              </div>

              <div className="poster-drop__info">
                <span className="poster-drop__marker">Latest drop</span>
                <h2 className="poster-drop__title" title={latestSong.title}>
                  <Link
                    to={`/song/${encodeURIComponent(latestSong.id)}`}
                    className="poster-drop__title-link"
                  >
                    {latestSong.title}
                  </Link>
                </h2>
                <m.button
                  type="button"
                  className="poster-drop__play"
                  onClick={() => playSong(latestSong, orderedSongs)}
                  aria-label={
                    isLatestPlaying ? `Pause ${latestSong.title}` : `Play ${latestSong.title}`
                  }
                  aria-pressed={isLatestPlaying}
                  whileTap={{ scale: 0.94 }}
                  whileHover={{ scale: 1.03 }}
                  transition={SPRING_SNAPPY}
                >
                  <PlayPauseIcon
                    isPlaying={isLatestPlaying}
                    isLoading={isLatestCurrent && isBuffering}
                    size={20}
                  />
                  <span>{isLatestPlaying ? 'PAUSE' : 'PLAY'}</span>
                </m.button>
              </div>
            </section>
          </RevealSection>
        ) : null}
      </div>
    </div>
  )
}
