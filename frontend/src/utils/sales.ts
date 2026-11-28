import type { Performance } from "../api/types";
import { openExternalLink } from "../telegram/webapp";

/** Безопасная ссылка оператора: только https:// с хостом и без пробелов */
export function operatorUrl(p: Pick<Performance, "ticket_url">): string {
  const u = (p.ticket_url ?? "").trim();
  return /^https:\/\/[^\s/]+\S*$/i.test(u) ? u : "";
}

/** Сеанс продаётся у внешнего оператора (режим выбран в кабинете и ссылка на сеанс корректна) */
export const isExternalSale = (p: Pick<Performance, "sales_mode" | "ticket_url">) => p.sales_mode === "external" && !!operatorUrl(p);

/**
 * Явный переход к оператору: вызывается только по нажатию кнопки, подписанной «Купить у оператора».
 * Внутри Telegram открывается через openLink, не в iframe приложения; нативную покупку это не подменяет.
 */
export function openOperator(p: Pick<Performance, "ticket_url">): boolean {
  const url = operatorUrl(p);
  if (!url) return false;
  openExternalLink(url);
  return true;
}
