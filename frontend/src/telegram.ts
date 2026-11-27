declare global {
  interface Window { Telegram?: any }
}

export const tg = () => window.Telegram?.WebApp;

export function ready() {
  tg()?.ready();
  tg()?.expand?.();
}

export function initDataRaw(): string {
  return tg()?.initData ?? "";
}

export function startParam(): string {
  const fromTg = tg()?.initDataUnsafe?.start_param;
  const fromUrl = new URLSearchParams(location.search).get("tgWebAppStartParam");
  return fromTg || fromUrl || "";
}

export function openTicket(url: string) {
  if (tg()?.openLink) tg().openLink(url);
  else window.open(url, "_blank");
}