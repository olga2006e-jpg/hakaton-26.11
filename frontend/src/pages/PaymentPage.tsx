import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { useBackOverride } from "../components/Layout/BackContext";
import PaymentMethods, { type PaymentMethodId } from "../components/PaymentMethods/PaymentMethods";
import Button from "../components/ui/Button";
import Icon from "../components/ui/Icon";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { haptic, openExternalLink } from "../telegram/webapp";
import { formatDateTime, formatPrice, plural, sceneLabel } from "../utils/format";
import { isValidEmail } from "../utils/email";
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
  // Email живёт только в состоянии этого компонента: не попадает в адрес, localStorage, логи и запросы
  const [email, setEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  // «Назад» с экрана подтверждения возвращает к оформлению, а не уводит с него
  useBackOverride(opened ? () => setOpened(false) : null);
  const emailError = !email.trim()
    ? ""
    : !isValidEmail(email)
      ? "Проверьте адрес: он должен выглядеть как name@example.com"
      : "";
  const showEmailError = emailTouched && !!emailError;

  if (loading) {
    return (
      <div className="page">
        <PageHeader title="Оплата" />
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

  const pay = (e: FormEvent) => {
    e.preventDefault();
    setEmailTouched(true);
    if (emailError) {
      haptic.notify("error");
      emailRef.current?.focus();
      return;
    }
    // Адрес почты не передаём: API предварительного заполнения билетной системы не подтверждён.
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
    <form className="page" onSubmit={pay} noValidate>
      <PageHeader title="Оплата" />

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
        <h2 className="section-title">Электронная почта</h2>
        <div className={styles.field}>
          <label htmlFor="checkout-email">Email для билетов (необязательно)</label>
          <input
            id="checkout-email"
            ref={emailRef}
            className={styles.input}
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={254}
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setEmailTouched(true)}
            aria-invalid={showEmailError}
            aria-describedby={showEmailError ? "checkout-email-hint checkout-email-error" : "checkout-email-hint"}
          />
          {showEmailError && (
            <p id="checkout-email-error" className={styles.fieldError} role="alert">
              {emailError}
            </p>
          )}
          <p id="checkout-email-hint" className={styles.fieldHint}>
            Адрес не сохраняется и не передаётся билетной системе. Для получения билетов укажите почту на странице оплаты.
          </p>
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
        <Button block type="submit">
          Оплатить {formatPrice(total)}
        </Button>
      </div>
    </form>
  );
}
