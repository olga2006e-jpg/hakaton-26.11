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
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
