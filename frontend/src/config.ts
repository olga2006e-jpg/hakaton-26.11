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
  // Покупка в приложении: выключена, пока backend не подтвердил, что оплаченный заказ можно исполнить
  purchasingEnabled: env.VITE_PURCHASING_ENABLED === "true",
  // Проверка заказа на сервере после оплаты: как часто спрашиваем и сколько ждём, прежде чем сказать «ещё обрабатывается»
  orderPollMs: Number(env.VITE_ORDER_POLL_MS) || 1500,
  orderVerifyTimeoutMs: Number(env.VITE_ORDER_VERIFY_TIMEOUT_MS) || 30_000,
  // Промокоды: интерфейс включается только когда backend реализует проверку (quotePromo). Скидку всегда считает сервер.
  promoEnabled: env.VITE_PROMO_ENABLED === "true",
  // Логотип для экрана загрузки (светлая/тёмная тема). Утверждённый файл кладётся в public/brand/ — код менять не нужно.
  brandLogoLight: env.VITE_BRAND_LOGO_LIGHT || "/brand/logo-placeholder-light.svg",
  brandLogoDark: env.VITE_BRAND_LOGO_DARK || "/brand/logo-placeholder-dark.svg",
  // Длительность истории-картинки, мс (для видео берётся длина ролика)
  storyImageMs: Math.max(2000, Number(env.VITE_STORY_IMAGE_MS) || 7000),
  // Тестовые платежи: показываем зрителю, что деньги не списываются и билеты недействительны
  paymentTestMode: env.VITE_PAYMENT_TEST_MODE === "true",
  // Только vite dev: локальная тестовая схема зала. import.meta.env.DEV = false в сборке → ветка вырезается
  devHallFixture: import.meta.env.DEV && env.VITE_DEV_HALL_FIXTURE === "true",
} as const;
