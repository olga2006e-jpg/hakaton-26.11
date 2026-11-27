import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import Button from "../components/ui/Button";
import Icon from "../components/ui/Icon";
import PageHeader from "../components/ui/PageHeader";
import { config } from "../config";
import { telHref, theatre } from "../data/theatre";
import { useAsync } from "../hooks/useAsync";
import { getInitData, getTelegramUser } from "../telegram/webapp";
import styles from "./pages.module.css";

/**
 * «Мои билеты» — пока заглушка: билеты продаёт внешняя система (Яндекс Афиша),
 * и API для получения заказов зрителя у нас нет. Объясняем, где искать билеты,
 * а сотрудникам театра показываем вход в админку.
 */
export default function TicketsPage() {
  const navigate = useNavigate();
  const user = getTelegramUser();
  const canAuth = !!getInitData() || !!config.devTelegramId || config.useMocks;
  // Ошибку авторизации тихо игнорируем — для зрителя это не важно
  const { data: me } = useAsync(() => (canAuth ? api.authTelegram().catch(() => null) : Promise.resolve(null)), []);
  const ticketDesk = theatre.contacts[0];

  return (
    <div className="page">
      <PageHeader title="Мои билеты" subtitle={user ? `${user.first_name}, здравствуйте!` : undefined} />

      <div className={styles.ticketStub}>
        <Icon name="ticket" size={36} />
        <h2>Билеты приходят на почту</h2>
        <p>
          После оплаты Яндекс Афиша присылает электронные билеты на e-mail, указанный при покупке. Билеты
          именные — возьмите с собой документ.
        </p>
        <div style={{ marginTop: 18 }}>
          <Button block onClick={() => navigate("/")}>
            Выбрать спектакль
          </Button>
        </div>
      </div>

      <section className="section">
        <h2 className="section-title">Нужна помощь?</h2>
        <p>
          Билетный стол:{" "}
          <a href={telHref(ticketDesk.phone)} style={{ color: "var(--accent-ink)", fontWeight: 700 }}>
            {ticketDesk.phone}
          </a>
        </p>
        <p className="muted small">{ticketDesk.note}</p>
      </section>

      {me?.is_admin && (
        <section className="section">
          <h2 className="section-title">Для сотрудников</h2>
          <Button block variant="secondary" onClick={() => navigate("/admin")}>
            <Icon name="edit" size={16} /> Управление афишей
          </Button>
        </section>
      )}
    </div>
  );
}
