"use client";
import { Copy, FileText, Save, Send, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDay, formatMonth } from "@/lib/dates";
import { REPORT, type ReportStatus } from "@/lib/labels";
import { REPORT_PARTS, type ReportText, reportLetter } from "@/lib/report";
import type { ReportRow } from "@/server/domain/reports";
import Link from "@/ui/link";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, EmptyState, Field, Input, Pit, Skeleton, Textarea, type Tone } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import styles from "./accounts.module.css";
import { giveBack, openReport, review, write } from "./actions";

const TONE: Record<ReportStatus, Tone | undefined> = {
  not_started: undefined,
  ready: "warn",
  in_review: "info",
  sent: "good",
};
export const ReportChip = ({ report }: { report: ReportRow }) =>
  report.status === "not_started" && report.returnNote ? (
    <Chip tone="bad">راجع للتعديل</Chip>
  ) : (
    <Chip tone={TONE[report.status]}>{REPORT[report.status]}</Chip>
  );
export const reportNote = (r: ReportRow) =>
  r.status === "sent" && r.sentAt
    ? `اتبعت ${formatDay(r.sentAt)}`
    : r.returnNote
      ? `المطلوب: ${r.returnNote}`
      : r.writer
        ? `كتبه ${r.writer}`
        : "مستني التشغيل يكتبه";

/** Whose move it is decides what the button says */
export const reportStep = (r: ReportRow) =>
  r.status === "not_started" && r.writes
    ? "اكتبه"
    : (r.status === "ready" || r.status === "in_review") && r.reviews
      ? "راجعه"
      : "افتحه";

export function ReportLines({ reports, named }: { reports: ReportRow[]; named?: boolean }) {
  const [open, setOpen] = useState<ReportRow | null>(null);
  return (
    <>
      {reports.map((r) => (
        <div key={r.id} className="stat-row wrap">
          <Pit icon={FileText} />
          <span className="duo">
            <strong>{named ? r.customer.name : formatMonth(r.period)}</strong>
            <small>{[named && formatMonth(r.period), reportNote(r)].filter(Boolean).join(" · ")}</small>
          </span>
          <ReportChip report={r} />
          <Button onClick={() => setOpen(r)}>{reportStep(r)}</Button>
        </div>
      ))}
      <ReportDialog report={open} close={() => setOpen(null)} />
    </>
  );
}

/** Operations writes, the account manager reviews and sends. Anyone else reads. */
export function ReportDialog({ report, close }: { report: ReportRow | null; close: () => void }) {
  const { run, busy, toast } = useRun();
  // The last one stays while its window fades out.
  const [shown, setShown] = useState(report);
  const [text, setText] = useState<ReportText | null | "closed">(null);
  const [saved, setSaved] = useState<ReportText | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [leaving, setLeaving] = useState(false);
  if (report && report !== shown) {
    setShown(report);
    setText(null);
    setSaved(null);
    setAsking(false);
    setLeaving(false);
  }
  const id = report?.id;
  useEffect(() => {
    // Closed: the next time starts from the review again, and not in the middle of sending it back.
    if (!id) {
      setAsking(false);
      setLeaving(false);
      return;
    }
    // The same one again: nothing to write in until what was saved is here, or it would replace what is being written.
    setText(null);
    setSaved(null);
    let current = true;
    openReport(id)
      .catch(() => null)
      .then((r) => {
        if (!current) return;
        const found = r?.ok && r.data ? r.data : null;
        setSaved(found);
        setText(found ?? "closed");
      });
    return () => {
      current = false;
    };
  }, [id]);
  if (!shown) return null;

  const writing = shown.status === "not_started" && shown.writes;
  const reviewing = (shown.status === "ready" || shown.status === "in_review") && shown.reviews;
  const ref = { customerId: shown.customer.id, id: shown.id };
  const loaded = text !== null && text !== "closed" ? text : null;
  const unsaved =
    (loaded && saved && REPORT_PARTS.some(([key]) => loaded[key] !== saved[key])) || (asking && note.trim() !== "");
  const done = (message: string) => () => {
    toast(message);
    close();
  };
  const copy = () => {
    if (!loaded) return;
    navigator.clipboard.writeText(reportLetter(shown.customer.name, shown.period, loaded)).then(
      () => toast("التقرير اتنسخ. الصقه للعميل"),
      () => toast("المتصفح منع النسخ. علّم على النص وانسخه بإيدك.", { bad: true }),
    );
  };
  return (
    <>
      <Dialog
        open={report !== null}
        onOpenChange={() => (unsaved ? setLeaving(true) : close())}
        icon={FileText}
        width={760}
        title={`تقرير ${formatMonth(shown.period)}`}
        note={shown.customer.name}
        footer={
          loaded && (
            <>
              {!writing && (
                <Button icon={Copy} onClick={copy}>
                  انسخ النص
                </Button>
              )}
              {reviewing && !asking && (
                <Button
                  icon={Undo2}
                  onClick={() => {
                    setNote("");
                    setAsking(true);
                  }}
                >
                  رجّعه للتشغيل
                </Button>
              )}
              <span className="gap" />
              {writing && (
                <>
                  <Button
                    icon={Save}
                    disabled={busy}
                    onClick={() => run(() => write({ ...ref, ...loaded, finished: false }), done("المسودة اتحفظت"))}
                  >
                    احفظ مسودة
                  </Button>
                  <Button
                    primary
                    icon={Send}
                    disabled={busy}
                    onClick={() =>
                      run(() => write({ ...ref, ...loaded, finished: true }), done("التقرير وصل لمدير الحساب"))
                    }
                  >
                    خلص، ابعته للمراجعة
                  </Button>
                </>
              )}
              {reviewing && !asking && (
                <>
                  <Button
                    icon={Save}
                    disabled={busy}
                    onClick={() => run(() => review({ ...ref, ...loaded, sent: false }), done("التعديلات اتحفظت"))}
                  >
                    احفظ
                  </Button>
                  <Button
                    primary
                    icon={Send}
                    disabled={busy}
                    onClick={() => run(() => review({ ...ref, ...loaded, sent: true }), done("اتسجّل إنه اتبعت للعميل"))}
                  >
                    بعته للعميل
                  </Button>
                </>
              )}
            </>
          )
        }
      >
        <div className="body">
          {text === null && (
            <>
              <Skeleton height={90} />
              <Skeleton height={90} />
              <Skeleton height={90} />
            </>
          )}
          {text === "closed" && <EmptyState title="التقرير ما فتحش">ممكن العميل اتنقل من عندك. حدّث الصفحة.</EmptyState>}
          {loaded && shown.returnNote && writing && (
            <p className="form-error" role="note">
              مدير الحساب طلب: {shown.returnNote}
            </p>
          )}
          {asking && (
            <form
              className={styles.ask}
              onSubmit={(e) => {
                e.preventDefault();
                run(() => giveBack({ ...ref, note }), done("التقرير رجع للتشغيل"));
              }}
            >
              <Field label="محتاج يتعدّل إيه؟">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  required
                  minLength={3}
                  maxLength={500}
                  autoFocus
                />
              </Field>
              <Button type="submit" primary disabled={busy}>
                رجّعه
              </Button>
              <Button onClick={() => setAsking(false)}>لأ</Button>
            </form>
          )}
          {loaded &&
            REPORT_PARTS.map(([key, title, hint]) =>
              writing || reviewing ? (
                <Field key={key} label={title}>
                  <Textarea
                    rows={4}
                    maxLength={5000}
                    placeholder={hint}
                    value={loaded[key]}
                    onChange={(e) => setText({ ...loaded, [key]: e.target.value })}
                  />
                </Field>
              ) : (
                <section key={key} className={styles.part}>
                  <h2>{title}</h2>
                  <p>{loaded[key] || "لسه فاضي"}</p>
                </section>
              ),
            )}
          {loaded && reviewing && (
            <small>
              السيستم مش بيبعت حاجة للعميل. انسخ النص وابعته بنفسك، وبعدها دوس «بعته للعميل».{" "}
              <Link
                className="link"
                href={`/customers/${shown.customer.id}`}
                onClick={(e) => {
                  if (!unsaved) return;
                  e.preventDefault();
                  setLeaving(true);
                }}
              >
                رقم العميل في ملفه
              </Link>
            </small>
          )}
        </div>
      </Dialog>
      <Dialog
        open={leaving && report !== null}
        onOpenChange={() => setLeaving(false)}
        icon={FileText}
        width={420}
        title="تقفل من غير ما تحفظ؟"
        footer={
          <>
            <Button onClick={() => setLeaving(false)}>كمّل كتابة</Button>
            <span className="gap" />
            <Button primary onClick={close}>
              اقفل من غير حفظ
            </Button>
          </>
        }
      >
        <p className="body">اللي كتبته بعد آخر حفظ هيضيع.</p>
      </Dialog>
    </>
  );
}
