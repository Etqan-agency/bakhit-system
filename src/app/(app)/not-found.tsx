import { SearchX } from "lucide-react";
import { EmptyState } from "@/ui/primitives";

export default function NotFound() {
  return (
    <div className="card">
      <EmptyState icon={SearchX} title="مش لاقيين الصفحة دي">
        ممكن تكون اتنقلت، أو مش من صلاحياتك.
      </EmptyState>
    </div>
  );
}
