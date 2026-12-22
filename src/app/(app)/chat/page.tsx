import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import { requirePage } from "@/server/auth/session";
import { EmptyState } from "@/ui/primitives";

export const metadata: Metadata = { title: "المحادثات" };

export default async function ChatPage() {
  await requirePage("/chat");
  return (
    <EmptyState icon={MessagesSquare} title="اختار محادثة">
      كل عميل ليه غرفة جاهزة. ابحث باسمه، أو ابدأ كلام مع زميل.
    </EmptyState>
  );
}
