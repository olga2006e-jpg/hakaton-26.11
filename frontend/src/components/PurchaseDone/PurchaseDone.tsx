import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { OrderStatus, SupportInfo } from "../../api/types";
import { theatre, telHref } from "../../data/theatre";
import { formatLongDateTime, formatPrice } from "../../utils/format";
import { minorToMajor } from "../../utils/hall";
import Button from "../ui/Button";
import Icon from "../ui/Icon";
import styles from "./PurchaseDone.module.css";

interface Props {
  order: OrderStatus;
  /** Запасные значения, если сервер не прислал название/время (берутся из спектакля и сеанса) */
  fallbackTitle: string;
  fallbackStartsAt: string;
  /** Контакты кассы из настроек сервера; если их нет — проверенные контакты театра из справочника приложения */
  publicSupport?: SupportInfo;
  onDone: () => void;
}

const money = (minor: number) => formatPrice(minorToMajor(minor));

/** Что сказать о доставке: только то, что подтвердил сервер. «Отправлено» — исключительно при статусе sent. */
function deliveryText(order: OrderStatus): string | null {
  const email = order.customer_email?.trim();
  const st = order.delivery?.email;
  if (!st || st === "none") return null;
  if (st === "sent") return `Электронные билеты отправлены на почту: ${email}.`;
  if (st === "pending") return `Электронные билеты будут отправлены на указанную вами почту: ${email}.`;
  if (st === "failed") return `Электронные билеты будут отправлены на указанную вами почту: ${email}. Первая отправка не удалась — мы повторим попытку.`;
  if (st === "gave_up") return "Не удалось отправить электронные билеты на почту. Обратитесь в билетную кассу театра.";
  return "Отправка электронных билетов на почту пока не подключена. Обратитесь в билетную кассу театра.";
}

export default function PurchaseDone({ order: initial, fallbackTitle, fallbackStartsAt, publicSupport, onDone }: Props) {
  // Письмо уходит чуть позже подтверждения оплаты: пока статус «ожидает/повтор», несколько раз спрашиваем сервер
  const [order, setOrder] = useState(initial);
  useEffect(() => {
    let alive = true;
    let tries = 0;
    const tick = async () => {
      if (!alive || tries++ >= 8) return;
      const st = order.delivery?.email;
      if (st && st !== "pending" && st !== "failed") return;
      await new Promise((r) => setTimeout(r, 2000));
      if (!alive) return;
      try {
        const fresh = await api.purchase.getOrder(order.order_id);
        if (alive && fresh.status === "confirmed") setOrder((cur) => ({ ...cur, ...fresh }));
      } catch {
        /* сеть моргнула — экран остаётся с прежним статусом, это не ошибка покупки */
      }
    };
    void tick();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.delivery?.email]);
  const title = order.title || fallbackTitle;
  const when = formatLongDateTime(order.starts_at || fallbackStartsAt);
  const count = order.tickets_count ?? order.tickets?.length ?? 0;
  const ticketOffice = theatre.contacts[0];
  const phone = order.support?.phone || publicSupport?.phone || ticketOffice?.phone;
  const mail = order.support?.email || publicSupport?.email || theatre.contacts.find((c) => c.email)?.email;
  const delivery = deliveryText(order);

  return (
    <div className="page">
      <div className={styles.done} role="status" data-testid="purchase-done">
        <span className={styles.icon}>
          <Icon name="check" size={26} />
        </span>
        <h2>Билеты куплены</h2>
        <p className={styles.title}>{title}</p>
        <p className={styles.when}>{when}</p>

        <dl className={styles.facts}>
          {order.number && (
            <div>
              <dt>Номер заказа</dt>
              <dd data-testid="order-number">{order.number}</dd>
            </div>
          )}
          <div>
            <dt>Количество билетов</dt>
            <dd data-testid="tickets-count">{count}</dd>
          </div>
          <div>
            <dt>Оплачено</dt>
            <dd data-testid="paid-total">{money(order.total_minor)}</dd>
          </div>
        </dl>

        {delivery && (
          <p className={styles.delivery} data-testid="delivery" data-status={order.delivery?.email}>
            {delivery}
          </p>
        )}

        <p className={styles.support}>По всем вопросам, связанным с заказом, обращайтесь в билетную кассу театра.</p>
        <p className={styles.contacts} data-testid="support">
          {phone && <a href={telHref(phone)}>{phone}</a>}
          {mail && <a href={`mailto:${mail}`}>{mail}</a>}
        </p>

        {order.test_mode && (
          <p className={styles.demo} data-testid="demo-note">
            Демонстрационная покупка: билеты недействительны для входа.
          </p>
        )}
        <Button block onClick={onDone}>
          К афише
        </Button>
      </div>
    </div>
  );
}
