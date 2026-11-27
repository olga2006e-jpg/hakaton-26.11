import { useEffect } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ready, startParam } from "./telegram";
import Navigation from "./components/Navigation";
import HomePage from "./pages/HomePage";
import ShowPage from "./pages/ShowPage";
import PerformancePage from "./pages/PerformancePage";
import CheckoutPage from "./pages/CheckoutPage";
import AdminPage from "./pages/AdminPage";

// Заглушки для дополнительных страниц
function PlaceholderPage({ title, icon }: { title: string; icon: string }) {
  return (
    <div className="page text-center" style={{ paddingTop: 60 }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>{icon}</div>
      <h2 style={{ fontSize: 22, textTransform: "uppercase" }}>{title}</h2>
      <p className="text-muted mt-16">Раздел в разработке</p>
    </div>
  );
}

export default function App() {
  const nav = useNavigate();

  useEffect(() => {
    ready();
    const sp = startParam();
    if (sp === "admin") nav("/admin");
    else if (sp.startsWith("show_")) nav(`/show/${sp.slice(5)}`);
  }, [nav]);

  return (
    <div className="app-layout">
      <Navigation />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/show/:id" element={<ShowPage />} />
        <Route path="/performance/:perfId" element={<PerformancePage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/favorites" element={<PlaceholderPage title="Избранное" icon="❤️" />} />
        <Route path="/orders" element={<PlaceholderPage title="Мои билеты" icon="🎟" />} />
        <Route path="/profile" element={<PlaceholderPage title="Профиль" icon="👤" />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </div>
  );
}