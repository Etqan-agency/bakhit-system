import { ExternalLink, MessageCircle, Phone } from "lucide-react";
import { timeAgo } from "@/lib/dates";
import { STAGE, type Stage } from "@/lib/labels";
import { displayPhone } from "@/lib/phone";
import type { StoryEntry } from "@/server/domain/customer-file";
import { Chip, type Tone } from "@/ui/primitives";
import styles from "./customers.module.css";

const TONE: Record<Stage, Tone | undefined> = {
  sales: undefined,
  onboarding: "warn",
  operations: "info",
  subscription: "good",
  one_time: "info",
  done: undefined,
};
export const StageChip = ({ stage }: { stage: Stage }) => <Chip tone={TONE[stage]}>{STAGE[stage]}</Chip>;

type Reachable = { name: string; title: string | null; phone: string | null };
/** The person to talk to, one tap away from a call or WhatsApp */
export const Reach = ({ contact }: { contact: Reachable }) => (
  <div className={styles.reach}>
    <span className="duo">
      <strong>{contact.name}</strong>
      <small>
        {contact.title && `${contact.title} · `}
        {contact.phone ? <bdi className="num">{displayPhone(contact.phone)}</bdi> : "من غير رقم"}
      </small>
    </span>
    {contact.phone && (
      <span className="row">
        <a className="btn" href={`tel:${contact.phone}`}>
          <Phone size={15} />
          اتصال
        </a>
        <a className="btn" href={`https://wa.me/${contact.phone.slice(1)}`} target="_blank" rel="noreferrer">
          <MessageCircle size={15} />
          واتساب
        </a>
      </span>
    )}
  </div>
);

export const Story = ({ entries }: { entries: StoryEntry[] }) => (
  <ol className={styles.story}>
    {entries.map((e) => (
      <li key={e.id} data-update={e.update}>
        <strong>{e.title}</strong>
        {e.body && <p>{e.body}</p>}
        <small>
          {e.actor ?? "السيستم"} ·{" "}
          <time suppressHydrationWarning dateTime={e.at.toISOString()}>
            {timeAgo(e.at)}
          </time>
        </small>
      </li>
    ))}
  </ol>
);

export const OutLink = ({ href, children }: { href: string; children: string }) => (
  <a className="link row" href={href} target="_blank" rel="noreferrer">
    {children}
    <ExternalLink size={13} />
  </a>
);
