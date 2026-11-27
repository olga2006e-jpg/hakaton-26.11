/// <reference types="vite/client" />

// Описываем наши переменные окружения, чтобы TypeScript знал их типы
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_BOT_USERNAME?: string;
  readonly VITE_APP_SHORT_NAME?: string;
  readonly VITE_DEV_TELEGRAM_ID?: string;
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_TICKETS_FALLBACK_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
