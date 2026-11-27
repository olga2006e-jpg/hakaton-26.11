import { NavLink } from "react-router-dom";
import { haptic } from "../../telegram/webapp";
import Icon, { type IconName } from "../ui/Icon";
import styles from "./BottomNav.module.css";

/*
 * Почему нижняя панель, а не Sidebar: Mini App открывается на телефоне
 * в окне шириной ~360–430px. Боковое меню съело бы ширину или пряталось бы
 * за «бургером» (лишний тап). Нижние вкладки — привычный паттерн Telegram/iOS
 * и в зоне большого пальца. Стиль — как сетка меню сайта: тонкая линия сверху,
 * заглавные подписи, активная вкладка бордовая.
 */
const tabs: { to: string; label: string; icon: IconName }[] = [
  { to: "/", label: "Афиша", icon: "afisha" },
  { to: "/about", label: "О театре", icon: "info" },
  { to: "/news", label: "Новости", icon: "news" },
  { to: "/tickets", label: "Билеты", icon: "ticket" },
];

export default function BottomNav() {
  return (
    <nav className={styles.nav} aria-label="Разделы">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.to === "/"}
          replace // вкладки не копят историю: «назад» не прыгает между ними
          onClick={() => haptic.selection()}
          className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ""}`}
        >
          <Icon name={t.icon} size={22} />
          <span className={styles.label}>{t.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
