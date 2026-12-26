/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCK?: string
  readonly VITE_DISABLE_AUDIO_SW?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
