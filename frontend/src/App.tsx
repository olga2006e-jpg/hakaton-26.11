import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout/Layout";
import AboutPage from "./pages/AboutPage";
import AdminPage from "./pages/admin/AdminPage";
import AfishaPage from "./pages/AfishaPage";
import BookingPage from "./pages/BookingPage";
import NotFoundPage from "./pages/NotFoundPage";
import PaymentPage from "./pages/PaymentPage";
import ShowPage from "./pages/ShowPage";
import TicketsPage from "./pages/TicketsPage";

/*
 * Карта экранов:
 *   /              Афиша (главная)
 *   /show/:id      Спектакль           ← deep link ?startapp=show_ID
 *   /booking/:id   Выбор билетов       ?perf=ID
 *   /payment/:id   Оплата → openLink   ?perf=ID&cat=parter&qty=2
 *   /about         О театре, контакты, как добраться
 *   /news          (удалено) → редирект на афишу, чтобы старые ссылки не вели на 404
 *   /tickets       Мои билеты
 *   /admin         Админка             ← ?startapp=admin
 */
export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<AfishaPage />} />
        <Route path="show/:id" element={<ShowPage />} />
        <Route path="booking/:id" element={<BookingPage />} />
        <Route path="payment/:id" element={<PaymentPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="news" element={<Navigate to="/" replace />} />
        <Route path="tickets" element={<TicketsPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
