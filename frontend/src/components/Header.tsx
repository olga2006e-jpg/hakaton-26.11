import { Link, useLocation } from "react-router-dom";

export default function Header({ title }: { title?: string }) {
  const loc = useLocation();
  const isHome = loc.pathname === "/";

  return (
    <header className="site-header">
      <div className="header-inner">
        {isHome ? (
          <Link to="/" className="logo">
            <span className="logo-mark">П</span>
            ПОКРОВКА.ТЕАТР
          </Link>
        ) : (
          <>
            <Link to="/" className="nav-back">← Афиша</Link>
            <span className="logo" style={{ fontSize: 14 }}>
              {title ?? "Театр на Покровке"}
            </span>
            <span style={{ width: 60 }} /> {/* spacer */}
          </>
        )}
      </div>
    </header>
  );
}