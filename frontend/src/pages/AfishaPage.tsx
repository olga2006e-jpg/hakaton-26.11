import { useEffect, useMemo } from "react";
import { api } from "../api/client";
import ShowCard, { ShowCardSkeleton } from "../components/ShowCard/ShowCard";
import BrandLoader from "../components/BrandLoader/BrandLoader";
import Button from "../components/ui/Button";
import Icon from "../components/ui/Icon";
import { EmptyState, ErrorState } from "../components/ui/States";
import { useRole } from "../hooks/useRole";
import { useNavigate } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import styles from "./pages.module.css";

// Первая загрузка данных за сеанс приложения: пока она идёт, показываем экран запуска с логотипом (а не скелетоны)
let firstLoadDone = false;

export default function AfishaPage() {
  const navigate = useNavigate();
  const role = useRole();
  const { data: shows, loading, error, reload } = useAsync(() => api.getShows(), []);

  // Ближайшие — первыми; спектакли без дат — в конце
  const sorted = useMemo(
    () =>
      [...(shows ?? [])].sort((a, b) => {
        if (!a.next_date) return 1;
        if (!b.next_date) return -1;
        return a.next_date.localeCompare(b.next_date) || a.sort_order - b.sort_order;
      }),
    [shows],
  );

  useEffect(() => {
    if (!loading) firstLoadDone = true;
  }, [loading]);

  if (!firstLoadDone && (loading || error)) {
    return (
      <div className="page">
        <BrandLoader error={error} onRetry={reload} />
      </div>
    );
  }

  return (
    <div className={`page ${styles.catalogue}`}>
      {/* Единственное отличие витрины для администратора: кнопка входа в кабинет. Роль определяет сервер. */}
      {role === "admin" && (
        <div className={styles.adminEntry}>
          <Button size="sm" variant="secondary" onClick={() => navigate("/admin")} data-testid="admin-entry">
            <Icon name="edit" size={14} /> Управление
          </Button>
        </div>
      )}
      {loading && (
        <div className={styles.list}>
          <ShowCardSkeleton />
          <ShowCardSkeleton />
          <ShowCardSkeleton />
        </div>
      )}

      {error && <ErrorState error={error} onRetry={reload} />}

      {!loading && !error && sorted.length === 0 && (
        <EmptyState title="Пока пусто" text="Новые спектакли появятся совсем скоро. Загляните позже!" />
      )}

      {!loading && !error && sorted.length > 0 && (
        <div className={styles.list}>
          {sorted.map((show) => (
            <ShowCard key={show.id} show={show} />
          ))}
        </div>
      )}
    </div>
  );
}
