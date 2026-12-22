"use client";
import { ArrowRight, AtSign, Building2, Megaphone, MessagesSquare, Plus, UsersRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { normalizeArabic } from "@/lib/arabic";
import { cairoDay, formatDay, formatTime } from "@/lib/dates";
import type { ChatHits, RoomRow } from "@/server/domain/chat";
import { Keys } from "@/ui/interactive";
import { Face } from "@/ui/presence";
import { IconButton, Pit, SearchInput } from "@/ui/primitives";
import { find } from "./actions";
import styles from "./chat.module.css";
import { NewChat } from "./new-chat";

type Filter = "all" | "unread" | "me";
const EMPTY: Record<Filter, string> = {
  all: "لسه مفيش محادثات. ابحث باسم عميل عشان تفتح غرفته.",
  unread: "قريت كل حاجة.",
  me: "محدش بيشاورلك دلوقتي.",
};
const matches: Record<Filter, (r: RoomRow) => boolean> = {
  all: () => true,
  unread: (r) => r.unread > 0,
  me: (r) => r.mentioned,
};
const ICON = { customer: Building2, group: UsersRound, announcements: Megaphone, direct: MessagesSquare };

export const RoomFace = ({ room }: { room: Pick<RoomRow, "kind" | "title" | "presence"> }) =>
  room.kind === "direct" && room.presence ? (
    <Face name={room.title} presence={room.presence} />
  ) : (
    <Pit icon={ICON[room.kind]} />
  );

export const BackToRooms = () => (
  <Link className={`btn icon ${styles.back}`} href="/chat" aria-label="كل المحادثات">
    <ArrowRight size={16} />
  </Link>
);

/** The list on one side and what is open on the other. A phone shows one of them at a time. */
export function ChatFrame({ rooms, mayGroup, children }: { rooms: RoomRow[]; mayGroup: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [filter, setFilter] = useState<Filter>("all");
  const [starting, setStarting] = useState(false);
  const { query, setQuery, hits } = useChatSearch();
  const shown = rooms.filter(matches[filter]);
  const count = (f: Filter) => rooms.filter(matches[f]).length || undefined;
  return (
    <div className={styles.frame} data-open={pathname !== "/chat"}>
      <section className={`card ${styles.rooms}`} aria-label="المحادثات">
        <div className={styles.tools}>
          <div className="row">
            <SearchInput placeholder="ابحث في المحادثات" value={query} onChange={(e) => setQuery(e.target.value)} />
            <IconButton icon={Plus} label="محادثة جديدة" onClick={() => setStarting(true)} />
          </div>
          {!hits && (
            <Keys
              label="اعرض"
              value={filter}
              onChange={setFilter}
              options={[
                ["all", "الكل"],
                ["unread", "غير مقروءة", count("unread")],
                ["me", "@لي", count("me")],
              ]}
            />
          )}
        </div>
        <nav className={styles.list}>
          {hits ? (
            <Hits hits={hits} />
          ) : (
            <>
              <Link
                className={styles.room}
                href="/chat/mine"
                aria-current={pathname === "/chat/mine" ? "page" : undefined}
              >
                <Pit icon={AtSign} />
                <span className="duo">
                  <strong>إشاراتي ومهامي</strong>
                  <small>كل اللي موجّه ليك</small>
                </span>
              </Link>
              {shown.map((r) => (
                <RoomLink key={r.id} room={r} on={pathname === `/chat/${r.id}`} />
              ))}
              {!shown.length && <p className={styles.nothing}>{EMPTY[filter]}</p>}
            </>
          )}
        </nav>
      </section>
      <section className={`card ${styles.open}`}>{children}</section>
      <NewChat open={starting} close={() => setStarting(false)} mayGroup={mayGroup} />
    </div>
  );
}

const when = (at: Date) => (cairoDay(at) === cairoDay() ? formatTime(at) : formatDay(at));
const RoomLink = ({ room, on }: { room: RoomRow; on: boolean }) => (
  <Link className={styles.room} href={`/chat/${room.id}`} aria-current={on ? "page" : undefined}>
    <RoomFace room={room} />
    <span className="duo">
      <strong className={styles.clip}>{room.title}</strong>
      <small className={styles.clip}>{room.preview ?? "لسه محدش كتب"}</small>
    </span>
    <span className={styles.side}>
      {room.at && <small className="num">{when(new Date(room.at))}</small>}
      {(room.unread > 0 || room.mentioned) && (
        <span className={`num ${styles.unread}`}>
          {room.mentioned ? "@" : ""}
          {room.unread || ""}
        </span>
      )}
    </span>
  </Link>
);

function useChatSearch() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ChatHits | null>(null);
  const latest = useRef("");
  const needle = normalizeArabic(query);
  useEffect(() => {
    latest.current = needle;
    if (needle.length < 2) return setHits(null);
    const wait = setTimeout(async () => {
      const result = await find(needle).catch(() => null);
      if (latest.current === needle && result?.ok) setHits(result.data);
    }, 200);
    return () => clearTimeout(wait);
  }, [needle]);
  return { query, setQuery, hits };
}

function Hits({ hits }: { hits: ChatHits }) {
  const talk = [
    { title: "الرسايل", items: hits.messages },
    { title: "الملفات", items: hits.files },
  ].filter((g) => g.items.length);
  if (!hits.rooms.length && !talk.length) return <p className={styles.nothing}>مفيش نتايج.</p>;
  return (
    <>
      {hits.rooms.map((r) => (
        <RoomLink key={r.id} room={r} on={false} />
      ))}
      {talk.map(({ title, items }) => (
        <section key={title}>
          <h2 className={styles.label}>{title}</h2>
          {items.map((h) => (
            <Link key={h.id} className={styles.room} href={`/chat/${h.roomId}?at=${h.under}`}>
              <span className="duo">
                <strong className={styles.clip}>{h.body}</strong>
                <small className={styles.clip}>{h.title}</small>
              </span>
              <small className="num">{when(new Date(h.at))}</small>
            </Link>
          ))}
        </section>
      ))}
    </>
  );
}
