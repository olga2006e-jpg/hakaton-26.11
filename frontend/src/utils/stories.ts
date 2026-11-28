import { api } from "../api/client";
import type { PublicStory, Show } from "../api/types";
import { STORY_DEFAULT_MS } from "../api/types";
import { safeVideoUrl } from "../components/StoryMedia/StoryMedia";
import type { StoryItem } from "../components/StoryPlayer/StoryPlayer";

/** Афиша-по-умолчанию (пока сотрудники не настроили последовательность): ролик спектакля, иначе афиша, иначе первое фото */
export function itemFromShow(show: Show): StoryItem {
  const poster = show.poster_url?.trim() || show.gallery?.find((g) => g?.trim()) || "";
  const video = safeVideoUrl(show.trailer_url);
  const media = video ? ({ kind: "video", src: video } as const) : poster ? ({ kind: "image", src: poster } as const) : null;
  return { key: `show-${show.id}`, kind: video ? "video" : "poster", title: show.title, description: "", media, durationMs: 0, show, performanceId: null };
}

export function itemFromPublic(i: PublicStory): StoryItem {
  return {
    key: `story-${i.id}`,
    kind: i.kind,
    title: i.title,
    description: i.description,
    media: i.media.kind === "video" ? { kind: "video", src: i.media.src } : { kind: "image", src: i.media.src },
    durationMs: i.duration_ms || STORY_DEFAULT_MS,
    show: i.show,
    performanceId: i.performance_id,
  };
}

/**
 * Единая последовательность главного экрана. Настроена сотрудниками (configured) — показываем ровно её, без автодобавления афиш.
 * Не настроена (или сервер не ответил) — прежние истории по афишам спектаклей.
 */
export async function loadStoryItems(): Promise<{ items: StoryItem[]; configured: boolean }> {
  const res = await api.getStories().catch(() => null);
  if (res?.configured) return { items: res.items.map(itemFromPublic).filter((i) => i.media), configured: true };
  const shows = [...(await api.getShows())].sort((a, b) => {
    if (!a.next_date) return 1;
    if (!b.next_date) return -1;
    return a.next_date.localeCompare(b.next_date) || a.sort_order - b.sort_order;
  });
  return { items: shows.map(itemFromShow), configured: false };
}
