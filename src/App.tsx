import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'

function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <section>
      <div className="page-header">
        <div>
          <h1>{title}</h1>
          <p className="page-header__subtitle">{description}</p>
        </div>
      </div>
    </section>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route
            index
            element={
              <PlaceholderPage
                title="Songs"
                description="Shared tracks ready for listening will appear here."
              />
            }
          />
          <Route
            path="song/:id"
            element={
              <PlaceholderPage
                title="Song"
                description="Individual track view and playback controls."
              />
            }
          />
          <Route
            path="admin"
            element={
              <PlaceholderPage
                title="Admin"
                description="Upload and manage shared tracks."
              />
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
