"use client";
import { BellRing, Eye, LayoutList, Share2 } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { formatDay, timeAgo } from "@/lib/dates";
import { ISSUE_STATUS, SLOT, STAGE } from "@/lib/labels";
import { customers as countCustomers } from "@/lib/plural";
import { type Actor, can } from "@/lib/policy";
import { MISSING, QUEUE } from "@/lib/work";
import type { Vacancy } from "@/server/domain/share";
import type { HeldWork, Mate } from "@/server/domain/team";
import { Block, Tabs } from "@/ui/interactive";
import { Drawer } from "@/ui/overlays";
import { Face } from "@/ui/presence";
import { ActionsHead, Button, Chip, EmptyState, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { work } from "./actions";
import styles from "./board.module.css";
import { NudgeDialog } from "./nudge";
import { ShareDialog } from "./share-dialog";

/** "بدون مسؤول": on top, with the one button that settles it */
export function Unowned({ free }: { free: Vacancy[] }) {
  // Kept after closing, and also when a colleague hands them out first: the window stays and says so.
  const [slot, setSlot] = useState<Vacancy["slot"] | null>(null);
  const [open, setOpen] = useState(false);
  const show = (s: Vacancy["slot"]) => {
    setSlot(s);
    setOpen(true);
  };
  return (
    <>
      {free.length > 0 && (
        <Block className={`card ${styles.strip}`}>
          <h2>بدون مسؤول</h2>
          <ul>
            {free.map((v) => (
              <li key={v.slot}>
                <Link href={QUEUE[v.slot]} className="duo">
                  <strong>
                    {countCustomers(v.customers.length)} {MISSING[v.slot]}
                  </strong>
                  <small>{v.customers.map((c) => c.name).join("، ")}</small>
                </Link>
                <Button icon={Share2} primary onClick={() => show(v.slot)}>
                  وزّعهم
                </Button>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {slot && <ShareDialog key={slot} open={open} close={() => setOpen(false)} pile={{ slot }} />}
    </>
  );
}

const idle = (m: Mate) => !m.awayUntil && m.actions === 0;
export function Mates({ user, team }: { user: Actor; team: Mate[] }) {
  const [show, setShow] = useState<"all" | "idle" | "away">("all");
  const [poke, setPoke] = useState<Mate | null>(null);
  const others = team.filter((m) => m.id !== user.id);
  const lists = { all: others, idle: others.filter(idle), away: others.filter((m) => m.awayUntil) };
  return (
    <>
      <Tabs
        label="الفريق"
        value={show}
        onChange={setShow}
        options={[
          ["all", "الكل", lists.all.length],
          ["idle", "من غير نشاط النهارده", lists.idle.length],
          ["away", "في إجازة", lists.away.length],
        ]}
      />
      {!lists[show].length && (
        <div className="card">
          <EmptyState
            title={
              show === "idle"
                ? "كل الموجودين اشتغلوا النهارده"
                : show === "away"
                  ? "محدش في إجازة"
                  : "مفيش حد في الفريق لسه"
            }
          />
        </div>
      )}
      <div className={styles.mates}>
        {lists[show].map((m) => (
          <article key={m.id} className={`card ${styles.mate}`} aria-label={m.name}>
            <div className="row">
              <Face name={m.name} presence={m.presence} />
              <span className="duo">
                <strong>{m.name}</strong>
                <small>{m.department ?? "كل الأقسام"}</small>
              </span>
            </div>
            <div className={styles.figures}>
              <div>
                <b className="num">{m.customers}</b>
                <small>عملاء</small>
              </div>
              <div>
                <b className="num">{m.tasks}</b>
                <small>مهام</small>
              </div>
              <div data-bad={m.late > 0}>
                <b className="num">{m.late}</b>
                <small>متأخر</small>
              </div>
              <div>
                <b className="num">{m.issues}</b>
                <small>مشكلات</small>
              </div>
            </div>
            <div>
              {m.awayUntil ? (
                <Chip tone="warn">في إجازة لحد {formatDay(new Date(m.awayUntil))}</Chip>
              ) : idle(m) ? (
                <Chip tone="bad">ما سجّلش حاجة النهارده</Chip>
              ) : (
                <Chip tone="good">نشيط النهارده</Chip>
              )}{" "}
              {m.lastAt && <small suppressHydrationWarning>آخر حركة {timeAgo(m.lastAt)}</small>}
            </div>
            {can(user, "user.view_board", m) && (
              <footer>
                {/* Opening it is written down, so it must not be fetched ahead. */}
                <Link className="btn" href={`/board/team/${m.id}`} prefetch={false}>
                  <Eye size={15} />
                  افتح لوحته
                </Link>
                <Button icon={BellRing} onClick={() => setPoke(m)}>
                  نكزة
                </Button>
              </footer>
            )}
          </article>
        ))}
      </div>
      <NudgeDialog person={poke} close={() => setPoke(null)} />
    </>
  );
}

/** "شغل الفريق": the real load in one table, and behind every line what it is made of */
export function LoadTable({ team }: { team: Mate[] }) {
  const { run } = useRun();
  const [open, setOpen] = useState<Mate | null>(null);
  const [held, setHeld] = useState<HeldWork | null>(null);
  const most = Math.max(1, ...team.map((m) => m.load));
  const show = (m: Mate) => {
    setHeld(null);
    setOpen(m);
    run(() => work(m.id), setHeld);
  };
  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>الموظف</th>
            <th className="md">الحمل</th>
            <th>عملاء</th>
            <th className="md">مهام</th>
            <th>متأخر</th>
            <th className="md">مشكلات</th>
            <ActionsHead />
          </tr>
        </thead>
        <tbody>
          {team.map((m) => (
            <tr key={m.id}>
              <td>
                <span className="duo">
                  <strong>{m.name}</strong>
                  <small>
                    {m.awayUntil ? `في إجازة لحد ${formatDay(new Date(m.awayUntil))}` : (m.department ?? "كل الأقسام")}
                  </small>
                </span>
              </td>
              <td className="md">
                <span className={styles.load}>
                  <b className="num">{m.load}</b>
                  <span className="bar">
                    <i style={{ width: `${(m.load / most) * 100}%` }} />
                  </span>
                </span>
              </td>
              <td className="num">{m.customers}</td>
              <td className="num md">{m.tasks}</td>
              <td>{m.late ? <Chip tone="bad">{m.late}</Chip> : <span className="num">0</span>}</td>
              <td className="num md">{m.issues}</td>
              <td>
                <Button icon={LayoutList} onClick={() => show(m)} aria-label={`عرض عمل ${m.name}`}>
                  عرض العمل
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Drawer
        open={open !== null}
        onOpenChange={() => setOpen(null)}
        title={`شغل ${open?.name ?? ""}`}
        note="اللي معاه دلوقتي"
      >
        {held?.person.id === open?.id && held ? <Held {...held} /> : <Skeleton height={180} />}
      </Drawer>
    </>
  );
}

function Held({ slots, tasks, issues }: HeldWork) {
  if (!slots.length && !tasks.length && !issues.length) {
    return <EmptyState title="مفيش شغل معاه">أول ما يتوزّع عليه حاجة هتظهر هنا.</EmptyState>;
  }
  return (
    <>
      <Pile title="مشكلات" count={issues.length}>
        {issues.map((i) => (
          <Line
            key={i.id}
            href={`/customers/${i.customer.id}?tab=issues`}
            title={i.title}
            note={`${i.customer.name} · ${ISSUE_STATUS[i.status]}`}
          />
        ))}
      </Pile>
      <Pile title="مهام" count={tasks.length}>
        {tasks.map((t) => (
          <Line
            key={t.id}
            href={`/customers/${t.customer.id}?tab=tasks`}
            title={t.title}
            note={`${t.customer.name} · ${t.dueOn ? formatDay(new Date(t.dueOn)) : "من غير موعد"}`}
          />
        ))}
      </Pile>
      <Pile title="عملاء" count={slots.length}>
        {slots.map((c) => (
          <Line
            key={`${c.id}:${c.slot}`}
            href={`/customers/${c.id}`}
            title={c.name}
            note={`${SLOT[c.slot]} · ${STAGE[c.stage]}`}
          />
        ))}
      </Pile>
    </>
  );
}
const Pile = ({ title, count, children }: { title: string; count: number; children: ReactNode }) =>
  count > 0 && (
    <section className="stack">
      <h3>
        {title} <small className="num">{count}</small>
      </h3>
      {children}
    </section>
  );
const Line = ({ href, title, note }: { href: string; title: string; note: string }) => (
  <Link className="stat-row" href={href}>
    <span className="duo">
      <strong>{title}</strong>
      <small>{note}</small>
    </span>
  </Link>
);
