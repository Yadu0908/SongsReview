export function AboutPage() {
  return (
    <section className="about-page" aria-labelledby="about-heading">
      <div className="page-header">
        <h1 id="about-heading">About</h1>
      </div>

      <article className="about-card">
        <section className="about-section" aria-labelledby="why-heading">
          <h2 id="why-heading" className="about-section__heading">
            Why this exists
          </h2>
          <p className="about-section__body">
            I make music, and I used to send every new track to friends on WhatsApp. They had to
            download it, and it filled up their phone storage. So I built my own place for it. Now
            I just send a link, you listen right in the browser, and tell me what you think.
          </p>
        </section>

        <section className="about-section" aria-labelledby="who-heading">
          <h2 id="who-heading" className="about-section__heading">
            Who it&apos;s for
          </h2>
          <p className="about-section__body">
            Friends and anyone I share a link with. Only I upload here. These are my own songs.
          </p>
        </section>

        <footer className="about-signoff">Yadu (Tabahi on the beat)</footer>
      </article>
    </section>
  )
}
