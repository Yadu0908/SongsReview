import { Link } from 'react-router-dom'
import { EmptyState } from '../components/StateViews.tsx'

export function NotFoundPage() {
  return (
    <section aria-label="Page not found">
      <div className="page-header">
        <h1>Page not found</h1>
      </div>
      <EmptyState
        title="Nothing at this address"
        description="The link you opened does not exist in SongReviewWeb."
        action={
          <Link to="/" className="btn btn--primary">
            Back to songs
          </Link>
        }
      />
    </section>
  )
}
