import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api/client";
import { config } from "../config";
import type { OrderStatus } from "../api/types";
import { invoicesSupported, isInvoiceUrl, openInvoice } from "../telegram/webapp";

/*
 * Покупка через нативную оплату Telegram. Порядок строго такой:
 *   1) backend создаёт заказ, удерживает места и возвращает invoice_url (сумму считает он, не мы);
 *   2) openInvoice(invoice_url) — окно оплаты рисует Telegram, мы карт не видим;
 *   3) ответ клиента «paid» НЕ выдаёт билет: мы спрашиваем у backend статус заказа и показываем успех
 *      только при status = "confirmed" (бот уже получил successful_payment и билеты оформлены).
 */

export type Phase =
  | { kind: "idle" }
  | { kind: "creating" }
  | { kind: "paying"; orderId: string }
  | { kind: "verifying"; orderId: string; pendingNote: boolean }
  | { kind: "confirmed"; order: OrderStatus }
  | { kind: "delayed"; orderId: string } // оплату увидели, но заказ ещё не подтверждён сервером
  | { kind: "cancelled" }
  | { kind: "failed"; message: string }
  | { kind: "error"; message: string; unavailableSeatIds?: string[]; newTotalMinor?: number };

export interface PurchaseInput {
  perfId: number;
  seatIds: string[];
  /** Сумма, которую видит зритель (в минимальных единицах); backend её не принимает, мы лишь сверяем ответ */
  expectedTotalMinor: number;
  currency: string;
  /** Места/цены — статичные тестовые данные (dev-фикстура): по ним покупка разрешена только в тестовом режиме */
  staticSource?: boolean;
  /** Промокод, который сервер уже проверил (quotePromo); expectedTotalMinor тогда — итог из ответа сервера */
  promoCode?: string;
}


const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function usePurchase() {
  const [phase, setPhaseState] = useState<Phase>({ kind: "idle" });
  const phaseRef = useRef(phase);
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const inFlight = useRef(false); // защита от повторных нажатий (двойной тап, MainButton + кнопка)
  const alive = useRef(true);
  const key = useRef<{ sig: string; value: string } | null>(null);
  // Что именно мы оплачивали: итоговый экран показывается, только если подтверждённый заказ с этим совпадает
  const expected = useRef<{ total: number; count: number; currency: string } | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const verify = useCallback(async (orderId: string, pendingNote: boolean) => {
    setPhase({ kind: "verifying", orderId, pendingNote });
    const started = Date.now();
    while (alive.current) {
      try {
        const order = await api.purchase.getOrder(orderId);
        if (!alive.current) return;
        if (order.status === "confirmed") {
          key.current = null;
          const exp = expected.current;
          // Сверка: сумма, валюта и число билетов подтверждённого заказа = то, что мы оплачивали. Иначе «куплено» не показываем.
          if (exp && (order.total_minor !== exp.total || order.currency !== exp.currency || (order.tickets && order.tickets.length !== exp.count))) {
            setPhase({ kind: "failed", message: `Данные заказа${order.number ? ` ${order.number}` : ""} не совпали с покупкой. Не оплачивайте повторно — обратитесь в билетную кассу театра.` });
            return;
          }
          setPhase({ kind: "confirmed", order });
          return;
        }
        if (order.status === "cancelled" || order.status === "expired" || order.status === "failed") {
          key.current = null;
          setPhase({ kind: "failed", message: "Заказ не оформлен. Если деньги списались, обратитесь в билетный стол." });
          return;
        }
      } catch {
        /* сеть могла моргнуть — пробуем ещё */
      }
      if (Date.now() - started > config.orderVerifyTimeoutMs) break;
      await new Promise((r) => setTimeout(r, config.orderPollMs));
    }
    if (alive.current) setPhase({ kind: "delayed", orderId });
  }, []);

  const start = useCallback(
    async (input: PurchaseInput) => {
      const cur = phaseRef.current.kind;
      if (inFlight.current || !(cur === "idle" || cur === "cancelled" || cur === "failed" || cur === "error")) return;
      if (input.seatIds.length === 0) return;
      if (config.devHallFixture) {
        setPhase({ kind: "error", message: "Покупка билетов пока недоступна." });
        return;
      }
      inFlight.current = true;
      try {
        // Статичные данные не должны превращаться в настоящую транзакцию
        if (input.staticSource && !config.paymentTestMode) {
          setPhase({ kind: "error", message: "Покупка недоступна: используются тестовые данные." });
          return;
        }
        if (!invoicesSupported()) {
          setPhase({ kind: "error", message: "Оплатить можно только в приложении Telegram." });
          return;
        }
        setPhase({ kind: "creating" });
        const sig = `${input.perfId}:${[...input.seatIds].sort().join(",")}:${input.promoCode ?? ""}`;
        // Ключ идемпотентности: при повторе после сбоя сети backend вернёт тот же заказ, а не создаст второй
        if (!key.current || key.current.sig !== sig) key.current = { sig, value: newKey() };

        let order;
        try {
          order = await api.purchase.createOrder(input.perfId, input.seatIds, key.current.value, input.promoCode);
        } catch (e) {
          if (!alive.current) return;
          if (e instanceof ApiError && e.status === 409) {
            const body = e.body as { unavailable_seat_ids?: string[] } | null;
            key.current = null;
            setPhase({
              kind: "error",
              message: "Некоторые места уже заняты. Выберите другие.",
              unavailableSeatIds: body?.unavailable_seat_ids ?? [],
            });
          } else if (e instanceof ApiError && (e.status === 404 || e.status === 501)) {
            setPhase({ kind: "error", message: "Покупка билетов пока недоступна." });
          } else if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
            setPhase({ kind: "error", message: "Не удалось подтвердить вашу личность. Откройте приложение из Telegram." });
          } else {
            setPhase({ kind: "error", message: "Не удалось начать покупку. Попробуйте ещё раз." });
          }
          return;
        }
        if (!alive.current) return;

        // Режим оплаты backend должен совпадать с настройкой приложения: тестовый фронтенд не должен работать с боевым
        // сервером, а боевой — показывать тестовые счета. Иначе оплату не открываем, заказ отменяем.
        if (Boolean(order.test_mode) !== config.paymentTestMode) {
          void api.purchase.cancelOrder(order.order_id).catch(() => undefined);
          key.current = null;
          setPhase({
            kind: "error",
            message: config.paymentTestMode
              ? "Тестовая оплата не настроена."
              : "Режим оплаты не совпадает с настройками приложения. Покупка остановлена.",
          });
          return;
        }
        // Сумму и валюту определил backend. Если они не совпали с тем, что видит зритель, оплату не открываем.
        if (order.currency !== input.currency || order.total_minor !== input.expectedTotalMinor) {
          void api.purchase.cancelOrder(order.order_id).catch(() => undefined);
          key.current = null;
          setPhase({ kind: "error", message: "Стоимость изменилась. Проверьте сумму и нажмите «Купить» ещё раз.", newTotalMinor: order.total_minor });
          return;
        }
        // В openInvoice попадает только платёжная ссылка Telegram, пришедшая от backend
        if (!isInvoiceUrl(order.invoice_url)) {
          void api.purchase.cancelOrder(order.order_id).catch(() => undefined);
          key.current = null;
          setPhase({ kind: "error", message: "Не удалось начать оплату. Попробуйте позже." });
          return;
        }

        expected.current = { total: order.total_minor, count: input.seatIds.length, currency: order.currency };
        setPhase({ kind: "paying", orderId: order.order_id });
        let result;
        try {
          result = await openInvoice(order.invoice_url);
        } catch {
          setPhase({ kind: "error", message: "Не удалось открыть окно оплаты." });
          return;
        }
        if (!alive.current) return;
        if (result === "cancelled") {
          void api.purchase.cancelOrder(order.order_id).catch(() => undefined);
          key.current = null;
          setPhase({ kind: "cancelled" });
        } else if (result === "failed") {
          key.current = null;
          setPhase({ kind: "failed", message: "Платёж не подтверждён. Проверьте статус заказа перед повторной оплатой." });
        } else {
          // paid | pending: итог решает сервер
          await verify(order.order_id, result === "pending");
        }
      } finally {
        inFlight.current = false;
      }
    },
    [verify],
  );

  const recheck = useCallback(() => {
    const p = phaseRef.current;
    if (p.kind === "delayed" && !inFlight.current) {
      inFlight.current = true;
      void verify(p.orderId, true).finally(() => {
        inFlight.current = false;
      });
    }
  }, [verify]);

  const reset = useCallback(() => {
    if (!inFlight.current) setPhase({ kind: "idle" });
  }, []);

  return { phase, start, recheck, reset };
}
