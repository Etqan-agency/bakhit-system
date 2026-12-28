import { AtSign } from "lucide-react";
import type { Metadata } from "next";
import styles from "@/features/chat/chat.module.css";
import { BackToRooms } from "@/features/chat/frame";
import { NeedList } from "@/features/needs/needs";
import { MyTasks } from "@/features/operations/tasks";
import { formatDay, timeAgo } from "@/lib/dates";
import { NOTE_KIND } from "@/lib/needs";
import { requirePage } from "@/server/auth/session";
import { deskOf } from "@/server/desk";
import { mentionsOf } from "@/server/domain/chat";
import { promised } from "@/server/domain/needs";
import { myTasks } from "@/server/domain/operations";
import Link from "@/ui/link";
import { EmptyState } from "@/ui/primitives";

export const metadata: Metadata = { title: "إشاراتي ومهامي" };

/** Everything pointed at this person, wherever it was said */
export default async function MinePage() {
  const user = await requirePage("/chat");
  const [{ needs }, mentions, tasks, { upcoming, asked }] = await Promise.all([
    deskOf(user),
    mentionsOf(user),
    myTasks(user),
    promised(user),
  ]);
  const directed = needs.filter((n) => n.kind === "note" || n.kind === "reminder");
  const nothing = !directed.length && !mentions.length && !tasks.length && !upcoming.length && !asked.length;
  return (
    <>
      <header className={styles.head}>
        <BackToRooms />
        <h1>إشاراتي ومهامي</h1>
      </header>
      <div className={styles.mine}>
        {nothing && (
          <EmptyState icon={AtSign} title="مفيش حاجة موجّهة ليك">
            أول ما حد يشاورلك بـ @ أو يبعتلك ملاحظة، هتلاقيها هنا.
          </EmptyState>
        )}
        {directed.length > 0 && (
          <section className="stack">
            <h2>مستنية منك</h2>
            <NeedList needs={directed} />
          </section>
        )}
        {mentions.length > 0 && (
          <section className="stack">
            <h2>إشاراتي</h2>
            <div className="rows">
              {mentions.map((m) => (
                <Link key={m.id} className="searchline" href={`/chat/${m.roomId}?at=${m.under}`}>
                  <span className="duo">
                    <strong className={styles.clip}>{m.body}</strong>
                    <small>
                      {m.by} · {m.title}
                    </small>
                  </span>
                  <small suppressHydrationWarning>{timeAgo(m.at)}</small>
                </Link>
              ))}
            </div>
          </section>
        )}
        {tasks.length > 0 && (
          <section className="stack">
            <h2>مهامي</h2>
            <MyTasks tasks={tasks} />
          </section>
        )}
        {upcoming.length > 0 && (
          <section className="stack">
            <h2>هفكّرك بيهم</h2>
            <div className="rows">
              {upcoming.map((r) => (
                <Link key={r.id} className="searchline" href={`/customers/${r.customer.id}`}>
                  <span className="duo">
                    <strong>{r.customer.name}</strong>
                    {r.note && <small>{r.note}</small>}
                  </span>
                  <small>{formatDay(r.at)}</small>
                </Link>
              ))}
            </div>
          </section>
        )}
        {asked.length > 0 && (
          <section className="stack">
            <h2>طلبتها ومستني الرد</h2>
            {asked.map((n) => (
              <div key={n.id} className="stat-row">
                <span className="duo">
                  <strong>{n.body}</strong>
                  <small suppressHydrationWarning>
                    {[`${NOTE_KIND[n.kind]} لـ ${n.to}`, n.customer?.name, timeAgo(n.at)].filter(Boolean).join(" · ")}
                  </small>
                </span>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
