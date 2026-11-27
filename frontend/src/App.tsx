import { useEffect } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ready, startParam } from "./telegram";
import HomePage from "./pages/HomePage";
import ShowPage from "./pages/ShowPage";
import AdminPage from "./pages/AdminPage";

export default function App() {
  const nav = useNavigate();

  useEffect(() => {
    ready();
    const sp = startParam();
    if (sp === "admin") nav("/admin");
    else if (sp.startsWith("show_")) nav(`/show/${sp.slice(5)}`);
  }, []);

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/show/:id" element={<ShowPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}