// Первая реальная загрузка данных за сеанс приложения: до неё показываем экран запуска с логотипом.
let done = false;
export const bootDone = () => done;
export const markBootDone = () => {
  done = true;
};
