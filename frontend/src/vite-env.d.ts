/// <reference types="vite/client" />

// Описываем наши переменные окружения, чтобы TypeScript знал их типы
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_BOT_USERNAME?: string;
  readonly VITE_APP_SHORT_NAME?: string;
  readonly VITE_DEV_TELEGRAM_ID?: string;
  readonly VITE_USE_MOCKS?: string;
  /** "true" — включает покупку в приложении. По умолчанию выключена, пока backend не готов (см. docs/BACKEND_PAYMENT_CONTRACT.md) */
  readonly VITE_PURCHASING_ENABLED?: string;
  readonly VITE_ORDER_POLL_MS?: string;
  readonly VITE_ORDER_VERIFY_TIMEOUT_MS?: string;
  /** "true" — показывать, что платежи тестовые (деньги не списываются) */
  readonly VITE_PAYMENT_TEST_MODE?: string;
  /** "true" — ТОЛЬКО для разработки (vite dev): подставить локальную тестовую схему зала. В сборке для продакшена игнорируется. */
  readonly VITE_DEV_HALL_FIXTURE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
