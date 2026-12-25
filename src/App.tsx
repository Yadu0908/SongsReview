import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { SongDetailPage } from './pages/SongDetailPage.tsx'
import { SongsPage } from './pages/SongsPage.tsx'

function AdminPlaceholder() {
  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Admin</h1>
          <p className="page-header__subtitle">Upload and manage shared tracks.</p>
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
          <Route index element={<SongsPage />} />
          <Route path="song/:id" element={<SongDetailPage />} />
          <Route path="admin" element={<AdminPlaceholder />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
