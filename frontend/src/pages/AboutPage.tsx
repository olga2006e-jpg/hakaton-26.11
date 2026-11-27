import Button from "../components/ui/Button";
import Icon from "../components/ui/Icon";
import PageHeader from "../components/ui/PageHeader";
import { telHref, theatre } from "../data/theatre";
import { openExternalLink, openTelegramLink } from "../telegram/webapp";
import styles from "./pages.module.css";

// Всё, ради чего раньше ходили на сайт: о театре, контакты, схема проезда, правила.
export default function AboutPage() {
  return (
    <div className="page">
      <PageHeader title="О театре" subtitle={theatre.slogan} />

      <div className={styles.prose}>
        {theatre.about.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>

      <section className="section">
        <h2 className="section-title">Как добраться</h2>
        <ul className={styles.infoList}>
          <li>
            <Icon name="pin" />
            <div>
              <strong>{theatre.address}</strong>
              <span className="muted small">{theatre.hours}</span>
            </div>
          </li>
        </ul>

        {/* Карта-схема: iframe здесь допустим — это не оплата, а просмотр карты */}
        <iframe
          className={styles.map}
          src={theatre.links.mapWidget}
          title="Театр на Покровке на карте"
          loading="lazy"
        />
        <div style={{ marginTop: 8 }}>
          <Button block variant="secondary" onClick={() => openExternalLink(theatre.links.mapsSearch)}>
            <Icon name="external" size={16} /> Маршрут в Яндекс Картах
          </Button>
        </div>

        <ul className={styles.infoList} style={{ marginTop: 8 }}>
          {theatre.routes.map((r) => (
            <li key={r.metro}>
              <Icon name="metro" />
              <div>
                <strong>м. {r.metro}</strong>
                <span className="muted small">{r.text}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="section-title">Контакты</h2>
        <ul className={styles.infoList}>
          {theatre.contacts.map((c) => (
            <li key={c.label}>
              <Icon name="phone" />
              <div>
                <strong>{c.label}</strong>
                <a href={telHref(c.phone)}>{c.phone}</a>
                {c.note && <span className="muted small"> · {c.note}</span>}
                {c.email && (
                  <div>
                    <a href={`mailto:${c.email}`} className="small">
                      {c.email}
                    </a>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="section-title">Зрителям</h2>
        {theatre.rules.map((r) => (
          <details key={r.title} className={styles.details}>
            <summary>
              {r.title}
              <Icon name="chevron" size={18} />
            </summary>
            <p>{r.text}</p>
          </details>
        ))}
      </section>

      <section className="section">
        <h2 className="section-title">Мы в соцсетях</h2>
        <div className={styles.socials}>
          <Button variant="secondary" onClick={() => openTelegramLink(theatre.links.telegram)}>
            Telegram
          </Button>
          <Button variant="secondary" onClick={() => openExternalLink(theatre.links.vk)}>
            ВКонтакте
          </Button>
        </div>
        <p className="muted small" style={{ marginTop: 16 }}>
          {theatre.legalName}
        </p>
      </section>
    </div>
  );
}
