import { useNavigate } from "react-router-dom";
import Button from "../components/ui/Button";
import { EmptyState } from "../components/ui/States";

export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="page">
      <EmptyState
        title="Страница не найдена"
        text="Похоже, ссылка устарела."
        action={<Button onClick={() => navigate("/catalogue", { replace: true })}>Открыть афишу</Button>}
      />
    </div>
  );
}
