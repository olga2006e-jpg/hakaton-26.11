// Все настройки из .env собраны в одном месте.
// import.meta.env — так Vite отдаёт переменные с префиксом VITE_.

const env = import.meta.env;

export const config = {
  apiUrl: (env.VITE_API_URL ?? "").replace(/\/$/, ""), // убираем «/» в конце
  botUsername: env.VITE_BOT_USERNAME ?? "",
  appShortName: env.VITE_APP_SHORT_NAME || "app",
  devTelegramId: env.VITE_DEV_TELEGRAM_ID ?? "",
  useMocks: env.VITE_USE_MOCKS === "true",
  // Необязательно: префикс для афиш с относительным адресом (например, CDN). По умолчанию — корень сайта.
  posterBaseUrl: (env.VITE_POSTER_BASE_URL ?? "").replace(/\/$/, ""),
  ticketsFallbackUrl:
    env.VITE_TICKETS_FALLBACK_URL ||
    "https://widget.afisha.yandex.ru/w/venues/3105?clientKey=9e57245b-13e0-46ba-b269-f3594fa31d03",
} as const;
