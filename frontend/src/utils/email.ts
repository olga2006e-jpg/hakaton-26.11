/**
 * Лёгкая проверка адреса почты на клиенте: «что-то@домен.зона», без пробелов.
 * Это защита от опечаток, а не доказательство, что ящик существует.
 * Адрес нельзя писать в URL, логи и хранилища — см. PaymentPage.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/;

export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return v.length <= 254 && EMAIL_RE.test(v);
}
