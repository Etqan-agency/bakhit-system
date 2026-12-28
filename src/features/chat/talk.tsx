"use client";
import { Check, FileText, Info, Reply } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useOptimistic, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ack } from "@/features/needs/actions";
import { splitMentions } from "@/lib/chat";
import { cairoDay, formatTime, formatWeekday } from "@/lib/dates";
import { PRESENCE } from "@/lib/needs";
import { people as countPeople } from "@/lib/plural";
import type { Conversation, Message } from "@/server/domain/chat";
import Link from "@/ui/link";
import { ease } from "@/ui/motion";
import { Avatar, Button, IconButton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { read } from "./actions";
import { type Changes, Gone, MessageMenu, RemoveDialog, type Said } from "./changes";
import styles from "./chat.module.css";
import { Composer } from "./composer";
import { DetailsDrawer } from "./details";
import { BackToRooms, RoomFace } from "./frame";

const SILENT = {
  handed_over: "العميل بقى مع حد تاني. تقدر تقرا كل اللي اتقال هنا، من غير كتابة.",
  switched_off: "الحساب ده متوقف، فمفيش حد هيقرا رسالة جديدة. اللي اتقال قبل كده فاضل هنا.",
  not_member: "بتقرا من غير ما تكون في الغرفة. الكتابة للمسؤولين عن العميل.",
};
/** Messages of one person within this time stand together under one name. */
const TOGETHER_MS = 5 * 60_000;
/** Closer to the end than this, a new message scrolls into view by itself. */
const NEAR_END = 160;

export function Talk({ talk, at, older }: { talk: Conversation; at?: string; older: number }) {
  const [details, setDetails] = useState(false);
  const [editing, edit] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Said | null>(null);
  const changes: Changes = { editing, edit, remove: setRemoving };
  const [sending, add] = useOptimistic<string[], string>([], (all, body) => [...all, body]);
  const { messages } = talk;
  const posts = talk.kind === "announcements";
  const box = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  const newest = messages.at(-1);
  const latest = `${newest?.id}:${newest?.replies.length}:${sending.length}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: follows new messages, unless something older is being read
  useEffect(() => {
    const el = box.current;
    if (el && near.current && !at) el.scrollTop = el.scrollHeight;
  }, [latest]);
  useEffect(() => {
    if (!at) return;
    document.getElementById(`m-${at}`)?.scrollIntoView({ block: "center" });
    near.current = false;
  }, [at]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every message that arrives while this is on screen is read
  useEffect(() => {
    const seen = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", seen);
      read(talk.id).catch(() => {});
    };
    document.addEventListener("visibilitychange", seen);
    seen();
    return () => document.removeEventListener("visibilitychange", seen);
  }, [talk.id, newest?.id]);

  return (
    <>
      <header className={styles.head}>
        <BackToRooms />
        <RoomFace room={talk} />
        <div className="duo">
          <h1 className={styles.clip}>
            {talk.customerId && talk.opens ? (
              <Link href={`/customers/${talk.customerId}`}>{talk.title}</Link>
            ) : (
              talk.title
            )}
          </h1>
          <small>
            {talk.presence
              ? PRESENCE[talk.presence]
              : talk.kind === "direct"
                ? "الحساب متوقف"
                : posts
                  ? "بتوصل لكل الموظفين"
                  : talk.customerId
                    ? "غرفة الفريق. العميل مش بيشوفها"
                    : `أنت و${countPeople(talk.people.length)}`}
          </small>
        </div>
        <IconButton icon={Info} label="تفاصيل المحادثة" onClick={() => setDetails(true)} />
      </header>
      <div
        className={styles.messages}
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          near.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END;
        }}
      >
        {talk.older && (
          <Link className={`btn ${styles.older}`} scroll={false} href={`/chat/${talk.id}?take=${older}`}>
            الأقدم
          </Link>
        )}
        {!messages.length && !sending.length && (
          <p className={styles.nothing}>
            {posts ? "لسه مفيش إعلانات." : "لسه محدش كتب. اللي يتقال هنا بيفضل مع العميل حتى لو المسؤول اتغيّر."}
          </p>
        )}
        {messages.map((m, i) => {
          const before = messages[i - 1];
          const day = cairoDay(new Date(m.at));
          const newDay = !before || cairoDay(new Date(before.at)) !== day;
          const together =
            !newDay && before.author === m.author && +new Date(m.at) - +new Date(before.at) < TOGETHER_MS;
          return (
            <div key={m.id} className={styles.slot}>
              {newDay && (
                <small className={styles.day}>{day === cairoDay() ? "النهارده" : formatWeekday(new Date(m.at))}</small>
              )}
              {posts ? (
                <Announcement message={m} talk={talk} found={m.id === at} changes={changes} />
              ) : (
                <Bubble message={m} together={together} found={m.id === at} talk={talk} changes={changes} />
              )}
            </div>
          );
        })}
        {sending.map((body) => (
          <div key={body} className={styles.message} data-mine data-sending>
            <div className={styles.bubble}>
              <p dir="auto">{body}</p>
            </div>
          </div>
        ))}
      </div>
      {talk.canPost ? (
        <Composer
          roomId={talk.id}
          people={talk.people}
          label={posts ? "اكتب إعلان لكل الشركة" : "اكتب رسالة"}
          onSending={(body) => {
            near.current = true;
            if (!posts) add(body);
          }}
        />
      ) : (
        talk.silent && <p className={styles.silent}>{SILENT[talk.silent]}</p>
      )}
      <RemoveDialog message={removing} inCustomer={talk.customerId !== null} close={() => setRemoving(null)} />
      <DetailsDrawer talk={talk} open={details} close={() => setDetails(false)} />
    </>
  );
}

type EditProps = { message: Said; talk: Conversation; changes: Changes; again?: boolean };
/** Takes the place of the message until it is saved or left as it was */
function Editing({ message: m, talk, changes, again = false }: EditProps) {
  const done = () => changes.edit(null);
  return (
    <div id={`m-${m.id}`} className={styles.editing}>
      <Composer
        roomId={talk.id}
        people={talk.people}
        label="عدّل الرسالة"
        editing={{ id: m.id, body: m.body, called: m.mentions, hasFiles: m.files.length > 0, again }}
        onCancel={done}
        onSent={done}
      />
    </div>
  );
}

type AnnouncementProps = { message: Message; talk: Conversation; found: boolean; changes: Changes };
function Announcement({ message: m, talk, found, changes }: AnnouncementProps) {
  const { run } = useRun();
  const [replying, setReplying] = useState(false);
  const reply = useRef<HTMLButtonElement>(null);
  return (
    <article id={`m-${m.id}`} className={styles.announcement} data-found={found}>
      <div className="between">
        <strong>{m.author}</strong>
        <span className="row">
          <MessageMenu message={m} changes={changes} />
          <When message={m} />
        </span>
      </div>
      {m.removed ? (
        <Gone message={m} announcement />
      ) : changes.editing === m.id && m.canEdit ? (
        <Editing message={m} talk={talk} changes={changes} again />
      ) : (
        <Body message={m} />
      )}
      {m.seen !== null && !m.removed && (
        <details>
          <summary>
            اطّلع <span className="num">{m.seen}</span> من <span className="num">{m.seen + m.waitingFor.length}</span>
            {m.wroteBy && ` · كتبه ${m.wroteBy}`}
          </summary>
          {m.waitingFor.length > 0 && <small>لسه: {m.waitingFor.join("، ")}</small>}
        </details>
      )}
      {m.replies.map((r) => (
        <div key={r.id} className={styles.reply}>
          <Avatar name={r.author} />
          <div className="duo">
            <small>
              {r.author} · <When message={r} />
            </small>
            {r.removed ? (
              <Gone message={r} />
            ) : changes.editing === r.id && r.canEdit ? (
              <Editing message={r} talk={talk} changes={changes} />
            ) : (
              <Body message={r} />
            )}
          </div>
          <MessageMenu message={r} changes={changes} />
        </div>
      ))}
      {!m.removed && (
        <div className="row">
          {m.acked ? (
            <small className={styles.acked}>
              <Check size={13} /> اطّلعت
            </small>
          ) : (
            <Button primary icon={Check} onClick={() => run(() => ack(m.id))}>
              اطّلعت
            </Button>
          )}
          {!replying && (
            <Button ref={reply} icon={Reply} onClick={() => setReplying(true)}>
              رد
            </Button>
          )}
        </div>
      )}
      {replying && !m.removed && (
        <Composer
          roomId={talk.id}
          people={talk.people}
          label="اكتب ردك"
          replyToId={m.id}
          onCancel={() => {
            flushSync(() => setReplying(false));
            reply.current?.focus();
          }}
          onSent={() => setReplying(false)}
        />
      )}
    </article>
  );
}

const When = ({ message: m }: { message: Said }) => (
  <small className={styles.when}>
    {m.edited && !m.removed && "اتعدّلت · "}
    <span className="num">{formatTime(new Date(m.at))}</span>
  </small>
);

type BubbleProps = { message: Message; together: boolean; found: boolean; talk: Conversation; changes: Changes };
function Bubble({ message: m, together, found, talk, changes }: BubbleProps) {
  const named = talk.kind !== "direct";
  if (changes.editing === m.id && m.canEdit) return <Editing message={m} talk={talk} changes={changes} />;
  return (
    <motion.div
      id={`m-${m.id}`}
      className={styles.message}
      data-mine={m.mine || undefined}
      data-found={found}
      data-removed={m.removed ?? undefined}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease }}
    >
      {!m.mine && named && (together ? <span className={styles.indent} /> : <Avatar name={m.author} />)}
      <div className={styles.bubble}>
        {!m.mine && named && !together && <strong className={styles.author}>{m.author}</strong>}
        {m.removed ? <Gone message={m} /> : <Body message={m} />}
        <When message={m} />
      </div>
      <MessageMenu message={m} changes={changes} />
    </motion.div>
  );
}

const Body = ({ message: m }: { message: Said }) => (
  <>
    {m.body && (
      <p dir="auto">
        {splitMentions(m.body, m.mentions).map((part, i) =>
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never move
          typeof part === "string" ? part : <b key={i}>@{part.name}</b>,
        )}
      </p>
    )}
    {m.files.map((f) =>
      f.mime.startsWith("image/") ? (
        <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className={styles.picture}>
          {/* biome-ignore lint/performance/noImgElement: private files are served by our own route, not the optimiser */}
          <img src={`/api/files/${f.id}`} alt={f.name} loading="lazy" />
        </a>
      ) : (
        <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className={styles.file}>
          <FileText size={16} />
          <bdi className={styles.clip}>{f.name}</bdi>
        </a>
      ),
    )}
  </>
);
