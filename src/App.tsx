import { ThemeSwitcher } from './components/ThemeSwitcher.tsx'

export default function App() {
  return (
    <main style={{ padding: 'var(--space-xl) var(--space-lg)', maxWidth: '420px' }}>
      <h1>SongReviewWeb</h1>
      <p style={{ color: 'var(--color-muted)', marginTop: 'var(--space-xs)', marginBottom: 'var(--space-md)' }}>
        Theme system initialized (dark default, light, system).
      </p>
      <ThemeSwitcher />
    </main>
  )
}
