import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import PaymentMethods, { type PaymentMethodId } from "../components/PaymentMethods/PaymentMethods";
import Button from "../components/ui/Button";
import Icon from "../components/ui/Icon";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { haptic, openExternalLink } from "../telegram/webapp";
import { formatDateTime, formatPrice, plural, sceneLabel } from "../utils/format";
import { ticketUrl } from "../utils/links";
import { MAX_TICKETS, isBuyable, ticketCategories } from "../utils/shows";
import styles from "./pages.module.css";

export default function PaymentPage() {
  const { id } = useParams();
  const showId = Number(id);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);

  const [method, setMethod] = useState<PaymentMethodId>("card");
  const [opened, setOpened] = useState(false);

  if (loading) {
    return (
      <div className="page">
        <PageHeader title="Оплата" back={`/booking/${showId}`} />
        <Skeleton height={200} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page">
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  }
  if (!show) return null;

  // Восстанавливаем заказ из адреса ?perf=&cat=&qty=
  const perf = show.performances.find((p) => p.id === Number(params.get("perf")));
  const category = perf ? ticketCategories(perf).find((c) => c.id === params.get("cat")) : undefined;
  const quantity = Math.min(MAX_TICKETS, Math.max(1, Number(params.get("qty")) || 1));

  if (!perf || !category || !isBuyable(perf)) {
    return (
      <div className="page">
        <EmptyState
          icon="ticket"
          title="Заказ устарел"
          text="Этот сеанс уже недоступен. Выберите другой."
          action={<Button onClick={() => navigate(`/booking/${showId}`, { replace: true })}>Выбрать билеты</Button>}
        />
      </div>
    );
  }

  const total = category.price * quantity;
  const url = ticketUrl(perf); // ticket_url сеанса + UTM-метки

  const pay = () => {
    // По ТЗ: никакого iframe — открываем билетную систему через Telegram.WebApp.openLink
    openExternalLink(url);
    haptic.notify("success");
    setOpened(true);
  };

  if (opened) {
    return (
      <div className="page">
        <div className={styles.done}>
          <span className={styles.doneIcon}>
            <Icon name="check" size={26} />
          </span>
          <h2>Страница оплаты открыта</h2>
          <p>
            Выберите места, оплатите и укажите e-mail — электронные билеты придут на почту. Не забудьте паспорт:
            билеты именные.
          </p>
          <div className={styles.actions}>
            <Button block variant="secondary" onClick={() => openExternalLink(url)}>
              Открыть оплату снова
            </Button>
            <Button block onClick={() => navigate("/", { replace: true })}>
              Вернуться в афишу
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title="Оплата" back={`/booking/${showId}`} />

      <section className={styles.summary} aria-label="Ваш заказ">
        <h2 className={styles.summaryTitle}>{show.title}</h2>
        <div className={styles.row}>
          <span>Когда</span>
          <span>{formatDateTime(perf.starts_at)}</span>
        </div>
        <div className={styles.row}>
          <span>Где</span>
          <span>{sceneLabel(perf.scene)}</span>
        </div>
        <div className={styles.row}>
          <span>Места</span>
          <span>
            {category.name}, {quantity} {plural(quantity, ["билет", "билета", "билетов"])}
          </span>
        </div>
        <div className={styles.totalRow}>
          <span>Итого</span>
          <strong>{formatPrice(total)}</strong>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Способ оплаты</h2>
        <PaymentMethods value={method} onChange={setMethod} />
      </section>

      <div className="section">
        <p className={styles.notice}>
          <Icon name="lock" size={18} />
          <span>
            Оплата проходит на защищённой странице билетной системы театра (Яндекс Афиша). Там вы выберете
            конкретные кресла и подтвердите итоговую сумму.
          </span>
        </p>
      </div>

      <div className="sticky-cta" style={{ marginTop: 24 }}>
        <Button block onClick={pay}>
          Оплатить {formatPrice(total)}
        </Button>
      </div>
    </div>
  );
}
