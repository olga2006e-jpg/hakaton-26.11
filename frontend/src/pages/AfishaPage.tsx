import { useMemo } from "react";
import { api } from "../api/client";
import ShowCard, { ShowCardSkeleton } from "../components/ShowCard/ShowCard";
import { EmptyState, ErrorState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import styles from "./pages.module.css";

export default function AfishaPage() {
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

  return (
    <div className={`page ${styles.catalogue}`}>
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
