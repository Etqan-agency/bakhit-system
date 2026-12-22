import type { ReactNode } from "react";
import { ChatFrame } from "@/features/chat/frame";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { roomsOf } from "@/server/domain/chat";

export default async function ChatLayout({ children }: { children: ReactNode }) {
  const user = await requirePage("/chat");
  return (
    <ChatFrame rooms={await roomsOf(user)} mayGroup={can(user, "chat.create_group")}>
      {children}
    </ChatFrame>
  );
}
