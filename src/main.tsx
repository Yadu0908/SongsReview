import '@fontsource/anton/latin-400.css'
import '@fontsource/permanent-marker/latin-400.css'
import '@fontsource/space-grotesk/latin-400.css'
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-700.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LazyMotion, MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/app.css'
import App from './App.tsx'
import { PlayerProvider } from './context/PlayerContext.tsx'
import { ThemeProvider } from './context/ThemeContext.tsx'
import { UploadProvider } from './context/UploadContext.tsx'
import { initAudioCacheServiceWorker } from './utils/audioCache.ts'
import { loadMotionFeatures } from './utils/motionPresets.ts'

void initAudioCacheServiceWorker()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotionFeatures} strict>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <PlayerProvider>
              <UploadProvider>
                <App />
              </UploadProvider>
            </PlayerProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </LazyMotion>
    </MotionConfig>
  </StrictMode>,
)
