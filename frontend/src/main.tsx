import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { applyDeepLink } from "./telegram/deeplink";
import { initTelegram } from "./telegram/webapp";
import "./styles/global.css";

initTelegram(); // WebApp.ready() + expand() + тема
applyDeepLink(); // ?startapp=show_42 → /show/42

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* future-флаги включают поведение react-router v7 заранее (и убирают предупреждения) */}
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
