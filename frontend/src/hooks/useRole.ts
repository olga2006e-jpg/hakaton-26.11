import { useEffect, useState } from "react";
import { api } from "../api/client";
import { config } from "../config";
import { getInitData } from "../telegram/webapp";

/**
 * Роль пользователя — только то, что подтвердил сервер (подпись initData + список ADMIN_IDS → is_admin).
 * Имя пользователя Telegram и любые данные клиента на роль не влияют. Пока ответа нет — роль «unknown»: кнопок управления нет.
 * Режим просмотра («как зритель») меняет только интерфейс и никак не влияет на права на сервере.
 */
export type Role = "unknown" | "visitor" | "admin";

let cached: Promise<Role> | null = null;

function loadRole(): Promise<Role> {
  // Нет подписанных данных Telegram и не включён локальный dev-режим → сервер всё равно отклонит запрос; не спрашиваем
  if (!getInitData() && !config.devTelegramId && !config.useMocks) return Promise.resolve("visitor");
  cached ??= api
    .authTelegram()
    .then((me): Role => (me.is_admin === true ? "admin" : "visitor"))
    .catch((): Role => "visitor"); // 401/сеть: вести себя как зритель (витрина от роли не зависит)
  return cached;
}

/** Для тестов и «Выйти из режима»: сбросить кэш роли */
export function resetRoleCache() {
  cached = null;
}

export function useRole(): Role {
  const [role, setRole] = useState<Role>("unknown");
  useEffect(() => {
    let live = true;
    void loadRole().then((r) => live && setRole(r));
    return () => {
      live = false;
    };
  }, []);
  return role;
}
