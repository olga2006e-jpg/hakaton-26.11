import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { createOrder } from "../api/client";
import Header from "../components/Header";
import { fmtDateFull } from "../components/ShowCard";

export default function CheckoutPage() {
  const loc = useLocation();
  const nav = useNavigate();
  const data = loc.state as {
    perfId: number;
    showTitle: string;
    perfDate: string;
    seats: { row: string; number: number; price: number }[];
    total: number;
  } | null;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [payment, setPayment] = useState<"card" | "sbp">("card");
  const [loading, setLoading] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  if (!data) {
    return (
      <>
        <Header />
        <div className="page">
          <p className="text-muted">Нет данных заказа</p>
          <button className="btn-secondary mt-16" onClick={() => nav("/")}>К афише</button>
        </div>
      </>
    );
  }

  const canSubmit = name.trim() && phone.trim() && email.trim() && !loading;

  async function handleSubmit() {
    setLoading(true);
    try {
      const res = await createOrder({
        performance_id: data.perfId,
        seats: data.seats.map((s) => ({ row: s.row, number: s.number })),
        name, phone, email, payment_method: payment,
      });
      setOrderId(res.order_id);
    } catch (e: any) {
      alert(e.message ?? "Ошибка оформления");
    } finally {
      setLoading(false);
    }
  }

  // После успешной оплаты — показываем билет
  if (orderId) {
    return (
      <>
        <Header title="Билет оформлен" />
        <div className="page">
          <div className="text-center" style={{ padding: "20px 0" }}>
            <div style={{ fontSize: 48, marginBottom: 8 }}>✅</div>
            <h2 style={{ fontSize: 22, textTransform: "uppercase" }}>Билет оформлен</h2>
            <p className="text-muted">Номер заказа: {orderId}</p>
          </div>

          <div className="ticket">
            <div className="ticket-header">
              <h2>{data.showTitle}</h2>
              <div>Театр на Покровке</div>
            </div>
            <div className="ticket-body">
              <div className="ticket-qr">
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 32, marginBottom: 4 }}>▦</div>
                  <div>{orderId}</div>
                </div>
              </div>
              <div className="ticket-details">
                <div>
                  <div className="ticket-detail-label">Дата</div>
                  <div className="ticket-detail-value">{fmtDateFull(data.perfDate)}</div>
                </div>
                <div>
                  <div className="ticket-detail-label">Места</div>
                  <div className="ticket-detail-value">
                    {data.seats.map((s) => `Ряд ${s.row}, место ${s.number}`).join("; ")}
                  </div>
                </div>
                <div>
                  <div className="ticket-detail-label">Зритель</div>
                  <div className="ticket-detail-value">{name}</div>
                </div>
                <div>
                  <div className="ticket-detail-label">Оплачено</div>
                  <div className="ticket-detail-value">{data.total} ₽</div>
                </div>
              </div>
            </div>
          </div>

          <p className="text-muted text-center" style={{ fontSize: 13, marginTop: 16 }}>
            Билет также отправлен на {email}. Покажите QR-код на входе.
          </p>

          <button className="btn-primary mt-16" onClick={() => nav("/")}>
            Вернуться к афише
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <Header title="Оформление билета" />
      <div className="page">
        <h2 style={{ fontSize: 22, textTransform: "uppercase", marginBottom: 4 }}>Оформление заказа</h2>
        <p className="text-muted">{data.showTitle}</p>

        {/* Сводка */}
        <div className="checkout-summary">
          <h3>Ваш заказ</h3>
          <div className="checkout-row">
            <span>Спектакль</span>
            <span style={{ textAlign: "right", maxWidth: "60%" }}>{data.showTitle}</span>
          </div>
          <div className="checkout-row">
            <span>Дата</span>
            <span>{fmtDateFull(data.perfDate)}</span>
          </div>
          {data.seats.map((s, i) => (
            <div key={i} className="checkout-row">
              <span>Ряд {s.row}, место {s.number}</span>
              <span>{s.price} ₽</span>
            </div>
          ))}
          <div className="checkout-row total">
            <span>Итого к оплате</span>
            <span>{data.total} ₽</span>
          </div>
        </div>

        {/* Контактные данные */}
        <h3 style={{ fontSize: 16, textTransform: "uppercase", letterSpacing: 1, margin: "20px 0 12px" }}>
          Контактные данные
        </h3>
        <div className="form-group">
          <label className="form-label">Имя и фамилия *</label>
          <input className="form-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Иван Иванов" />
        </div>
        <div className="form-group">
          <label className="form-label">Телефон *</label>
          <input className="form-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 (___) ___-__-__" type="tel" />
        </div>
        <div className="form-group">
          <label className="form-label">Email для билета *</label>
          <input className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" type="email" />
        </div>

        {/* Способ оплаты */}
        <h3 style={{ fontSize: 16, textTransform: "uppercase", letterSpacing: 1, margin: "20px 0 12px" }}>
          Способ оплаты
        </h3>
        <div className="payment-methods">
          <div className={`payment-method ${payment === "card" ? "active" : ""}`} onClick={() => setPayment("card")}>
            <span className="payment-method-icon">💳</span>
            Банковская карта
          </div>
          <div className={`payment-method ${payment === "sbp" ? "active" : ""}`} onClick={() => setPayment("sbp")}>
            <span className="payment-method-icon">⚡</span>
            СБП
          </div>
        </div>

        <button className="btn-primary" disabled={!canSubmit} onClick={handleSubmit}>
          {loading ? "Оформление…" : `Оплатить ${data.total} ₽`}
        </button>

        <p className="text-muted text-center" style={{ fontSize: 12, marginTop: 12 }}>
          Нажимая кнопку, вы соглашаетесь с условиями оферты и политикой обработки персональных данных
        </p>
      </div>
    </>
  );
}