import { useMemo, useState } from "react";
import { api } from "../api/client";
import ShowCard, { ShowCardSkeleton } from "../components/ShowCard/ShowCard";
import Chips, { type ChipOption } from "../components/ui/Chips";
import { EmptyState, ErrorState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { monthKey, monthLabel } from "../utils/format";
import styles from "./pages.module.css";

export default function AfishaPage() {
  const { data: shows, loading, error, reload } = useAsync(() => api.getShows(), []);
  const [filter, setFilter] = useState("all");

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

  // Фильтры строим из данных: только месяцы, в которых что-то есть
  const options = useMemo(() => {
    const months = [...new Set(sorted.filter((s) => s.next_date).map((s) => monthKey(s.next_date!)))];
    const list: ChipOption<string>[] = [{ value: "all", label: "Все" }];
    months.forEach((m) => list.push({ value: m, label: monthLabel(m) }));
    if (sorted.some((s) => s.is_family)) list.push({ value: "family", label: "Детям" });
    return list;
  }, [sorted]);

  const visible = sorted.filter((s) => {
    if (filter === "all") return true;
    if (filter === "family") return s.is_family;
    return s.next_date ? monthKey(s.next_date) === filter : false;
  });

  return (
    <div className="page">
      <header className={styles.brand}>
        <div className={styles.logo} aria-label="Покровка.Театр">
          Покровка
          <br />
          <span>.</span>Театр
        </div>
        <p className={styles.tagline}>Первый по классике. Камерный театр в центре Москвы</p>
      </header>

      {!error && options.length > 1 && <Chips label="Фильтр афиши" options={options} value={filter} onChange={setFilter} />}

      {loading && (
        <div className={styles.list}>
          <ShowCardSkeleton />
          <ShowCardSkeleton />
        </div>
      )}

      {error && <ErrorState error={error} onRetry={reload} />}

      {!loading && !error && visible.length === 0 && (
        <EmptyState title="Пока пусто" text="Новые спектакли появятся совсем скоро. Загляните позже!" />
      )}

      {!loading && !error && visible.length > 0 && (
        <div className={styles.list}>
          {visible.map((show) => (
            <ShowCard key={show.id} show={show} />
          ))}
        </div>
      )}
    </div>
  );
}
