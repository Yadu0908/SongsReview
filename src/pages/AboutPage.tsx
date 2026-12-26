import * as m from 'motion/react-m'
import { SOCIAL_LINKS } from '../config/links.ts'
import { SPRING_SNAPPY } from '../utils/motionPresets.ts'

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="about-social-icon">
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
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="about-social-icon">
      <path
        d="M23.2 7.2a3 3 0 0 0-2.1-2.1C19.2 4.6 12 4.6 12 4.6s-7.2 0-9.1.5A3 3 0 0 0 .8 7.2 31.3 31.3 0 0 0 .3 12a31.3 31.3 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 9.1.5 9.1.5s7.2 0 9.1-.5a3 3 0 0 0 2.1-2.1 31.3 31.3 0 0 0 .5-4.8 31.3 31.3 0 0 0-.5-4.8Z"
        fill="#ff0000"
      />
      <path d="M9.7 15.1V8.9l6 3.1-6 3.1Z" fill="#ffffff" />
    </svg>
  )
}

export function AboutPage() {
  return (
    <section className="about-page" aria-labelledby="about-heading">
      <div className="about-stage">
        <h1 id="about-heading" className="about-heading">
          Hey, this is me, Tabahi on the beat.
        </h1>

        <div className="about-copy">
          <p className="about-lead">
            I make music. Earlier I used to send every new track to friends on WhatsApp, and it
            kept filling up their phones. So I built my own spot. You get a link, press play, and
            tell me what you think.
          </p>
          <p className="about-note">Only I upload here, and every song is mine.</p>
        </div>

        <div className="about-actions">
          <m.a
            href={SOCIAL_LINKS.instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="btn about-social-btn"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
          >
            <InstagramIcon />
            <span>Instagram</span>
          </m.a>

          <m.a
            href={SOCIAL_LINKS.youtube}
            target="_blank"
            rel="noopener noreferrer"
            className="btn about-social-btn"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_SNAPPY}
          >
            <YouTubeIcon />
            <span>YouTube</span>
          </m.a>
        </div>
      </div>
    </section>
  )
}
