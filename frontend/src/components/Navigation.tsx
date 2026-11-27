import { NavLink, useLocation } from "react-router-dom";

const navItems = [
  { to: "/", label: "Афиша", icon: "🎭" },
  { to: "/favorites", label: "Избранное", icon: "❤️" },
  { to: "/orders", label: "Мои билеты", icon: "🎟" },
  { to: "/profile", label: "Профиль", icon: "👤" },
];

export default function Navigation() {
  const loc = useLocation();
  // Не показываем навигацию на страницах покупки/админки
  const hideOn = ["/checkout", "/admin"];
  if (hideOn.some((p) => loc.pathname.startsWith(p))) return null;

  return (
    <>
      {/* Десктоп: боковая панель слева */}
      <nav className="desktop-sidebar">
        <div className="sidebar-logo">
          <span className="logo-mark">П</span>
          <span>ПОКРОВКА.ТЕАТР</span>
        </div>
        <ul className="sidebar-menu">
          {navItems.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className={({ isActive }) => (isActive ? "active" : "")}>
                <span className="nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="sidebar-footer">
          <a href="https://pokrovka-teatr.ru" target="_blank" rel="noreferrer" className="text-muted" style={{ fontSize: 12 }}>
            pokrovka-teatr.ru
          </a>
        </div>
      </nav>

      {/* Мобильный: нижняя панель */}
      <nav className="mobile-bottom-nav">
        {navItems.map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive ? "active" : "")}>
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
}