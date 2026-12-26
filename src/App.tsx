import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell.tsx'
import { AboutPage } from './pages/AboutPage.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { SongDetailPage } from './pages/SongDetailPage.tsx'
import { SongsPage } from './pages/SongsPage.tsx'

// Code-split /admin so listeners on / never download admin management code.
const AdminPage = lazy(() => import('./pages/AdminPage.tsx'))

function AdminLoadingFallback() {
  return (
    <section aria-label="Loading admin page">
      <div className="page-header">
        <div>
          <div className="skeleton" style={{ height: '30px', width: '120px' }} />
          <div
            className="skeleton"
            style={{ height: '16px', width: '260px', marginTop: 'var(--space-xs)' }}
          />
        </div>
      </div>
      <div className="skeleton" style={{ height: '240px', borderRadius: 'var(--radius-panel)' }} />
    </section>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<SongsPage />} />
          <Route path="song/:id" element={<SongDetailPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route
            path="admin"
            element={
              <Suspense fallback={<AdminLoadingFallback />}>
                <AdminPage />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
