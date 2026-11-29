import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import BrandLoader from "../components/BrandLoader/BrandLoader";
import StoryPlayer from "../components/StoryPlayer/StoryPlayer";
import Button from "../components/ui/Button";
import { EmptyState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { bootDone, markBootDone } from "../utils/boot";
import { loadStoryItems } from "../utils/stories";

const REVEAL_TIMEOUT_MS = 4000; // первую историю ждём не дольше: медленная сеть не должна держать зрителя на заставке

/**
 * Главный экран. Пока грузятся данные и первая история — заставка с логотипом (без искусственной задержки);
 * как только первая история готова (или прошло REVEAL_TIMEOUT_MS) — показываем её. Следующие подгружаются в фоне.
 */
export default function StoriesPage() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(loadStoryItems, []);
  const items = data?.items ?? [];
  const firstLoad = useRef(!bootDone()).current;
  const [revealed, setRevealed] = useState(!firstLoad);

  useEffect(() => {
    if (!loading && !error && data && items.length === 0) markBootDone();
  }, [loading, error, data, items.length]);

  // Предохранитель: заставка не висит дольше REVEAL_TIMEOUT_MS после получения данных
  useEffect(() => {
    if (revealed || loading || items.length === 0) return;
    const t = window.setTimeout(() => {
      markBootDone();
      setRevealed(true);
    }, REVEAL_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [revealed, loading, items.length]);

  if (loading) return firstLoad ? <BrandLoader /> : <div aria-busy="true" />;
  if (error) {
    if (firstLoad && !bootDone()) return <BrandLoader error={error} onRetry={reload} />;
    return (
      <div className="page">
        <EmptyState title="Не удалось загрузить афишу" text="Проверьте соединение и попробуйте ещё раз." action={<Button onClick={reload}>Повторить</Button>} />
      </div>
    );
  }
  // Нечего показывать (сотрудники скрыли всё, либо афиша пуста): открываем каталог, а не пустой экран
  if (items.length === 0) return data?.configured ? <Navigate to="/catalogue" replace /> : (
    <div className="page">
      <EmptyState title="Пока пусто" text="Новые спектакли появятся совсем скоро." action={<Button onClick={() => navigate("/catalogue")}>Афиша</Button>} />
    </div>
  );

  return (
    <>
      <StoryPlayer
        items={items}
        onReady={() => {
          markBootDone();
          setRevealed(true);
        }}
      />
      {!revealed && (
        <div style={{ position: "absolute", inset: 0, zIndex: 50, background: "var(--bg)" }}>
          <BrandLoader />
        </div>
      )}
    </>
  );
}
