import { Navigate, Route, Routes, useParams } from "react-router-dom";
import Layout from "./components/Layout/Layout";
import AboutPage from "./pages/AboutPage";
import AdminPage from "./pages/admin/AdminPage";
import AfishaPage from "./pages/AfishaPage";
import BookingPage from "./pages/BookingPage";
import NotFoundPage from "./pages/NotFoundPage";
import StoriesPage from "./pages/StoriesPage";
import ShowPage from "./pages/ShowPage";
import TicketsPage from "./pages/TicketsPage";

/*
 * Карта экранов:
 *   /              Истории — главный экран (полноэкранные истории по спектаклям)
 *   /catalogue     Афиша — список (кнопка «Галерея»)
 *   /show/:id      Спектакль           ← deep link ?startapp=show_ID
 *   /booking/:id   Выбор мест и покупка ?perf=ID
 *   /payment/:id   (удалено) → редирект на /booking/:id: выбор мест и покупка теперь на одном экране
 *   /about         О театре, контакты, как добраться
 *   /news          (удалено) → редирект на афишу, чтобы старые ссылки не вели на 404
 *   /tickets       Мои билеты
 *   /admin         Админка             ← ?startapp=admin
 */
/** Старые ссылки на отдельную страницу оплаты ведут на выбор мест */
function LegacyPaymentRedirect() {
  const { id } = useParams();
  return <Navigate to={`/booking/${Number(id) || ""}`} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<StoriesPage />} />
        <Route path="catalogue" element={<AfishaPage />} />
        <Route path="show/:id" element={<ShowPage />} />
        <Route path="booking/:id" element={<BookingPage />} />
        <Route path="payment/:id" element={<LegacyPaymentRedirect />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="news" element={<Navigate to="/" replace />} />
        <Route path="tickets" element={<TicketsPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
