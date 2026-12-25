import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <section className="page-empty">
      <h1>Page not found</h1>
      <p className="page-header__subtitle">
        The link you opened does not exist in SongReviewWeb.
      </p>
      <div style={{ marginTop: 'var(--space-md)' }}>
        <Link to="/" className="btn btn--primary">
          Back to songs
        </Link>
      </div>
    </section>
  )
}
