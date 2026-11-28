import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import BookingForm, { type BookingChoice } from "../components/BookingForm/BookingForm";
import Button from "../components/ui/Button";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { isBuyable } from "../utils/shows";

export default function BookingPage() {
  const { id } = useParams();
  const showId = Number(id);
  const [params] = useSearchParams(); // ?perf=12
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);

  const handleSubmit = ({ perfId, categoryId, quantity }: BookingChoice) => {
    // Выбор кладём в адрес: страница оплаты переживёт перезагрузку
    navigate(`/payment/${showId}?perf=${perfId}&cat=${categoryId}&qty=${quantity}`);
  };

  return (
    <div className="page">
      {/* Заголовок — название выбранного спектакля; пока грузим — нейтральная заглушка, при ошибке — «Билеты» */}
      <PageHeader
        title={show ? show.title : loading ? "Загрузка…" : "Билеты"}
        subtitle={show ? `Выбор билетов · ${show.age_rating}+` : " "}
      />

      {loading && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Skeleton height={40} />
          <Skeleton height={60} />
          <Skeleton height={60} />
          <Skeleton height={60} />
        </div>
      )}

      {error && <ErrorState error={error} onRetry={reload} />}

      {show && !show.performances.some(isBuyable) && (
        <EmptyState
          icon="ticket"
          title="Билетов нет"
          text="На ближайшие даты всё продано. Новые сеансы появятся в афише."
          action={<Button onClick={() => navigate("/")}>К афише</Button>}
        />
      )}

      {show && show.performances.some(isBuyable) && (
        <BookingForm show={show} initialPerfId={Number(params.get("perf")) || undefined} onSubmit={handleSubmit} />
      )}
    </div>
  );
}
