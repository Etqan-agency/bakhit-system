"use client";
import { CloudAlert, RefreshCw } from "lucide-react";
import { Button, EmptyState } from "@/ui/primitives";

export default function AppError({ reset }: { reset: () => void }) {
  return (
    <div className="card">
      <EmptyState icon={CloudAlert} title="الصفحة ما فتحتش">
        حصلت مشكلة عندنا. جرّب تاني، ولو اتكررت بلّغ المدير.
      </EmptyState>
      <div style={{ display: "grid", placeItems: "center", paddingBottom: 40 }}>
        <Button primary icon={RefreshCw} onClick={reset}>
          جرّب تاني
        </Button>
      </div>
    </div>
  );
}
