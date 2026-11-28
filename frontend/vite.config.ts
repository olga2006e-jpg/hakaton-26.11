import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // loadEnv читает .env, чтобы взять адрес backend для прокси
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [react()],
    server: {
      host: true, // доступ с телефона в той же Wi-Fi сети
      port: 5173,
      // Telegram открывает Mini App только по HTTPS, поэтому в dev мы
      // пробрасываем Vite через туннель (ngrok / cloudflared). Разрешаем эти домены.
      allowedHosts: [".ngrok-free.app", ".ngrok.app", ".trycloudflare.com", ".loca.lt"],
      // Все запросы /api/* уходят на FastAPI. Так фронт и бэк живут на одном
      // адресе, и не нужны ни CORS, ни второй туннель.
      proxy: {
        "/api": {
          target: env.VITE_PROXY_TARGET || "http://localhost:8000",
          changeOrigin: true,
        },
        // Загруженные в кабинете афиши и ролики отдаёт backend (/media/<id>.<ext>)
        "/media": {
          target: env.VITE_PROXY_TARGET || "http://localhost:8000",
          changeOrigin: true,
        },
      },
    },
  };
});
