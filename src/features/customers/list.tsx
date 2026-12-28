"use client";
import { ArrowDown, Bookmark, Download, FolderOpen, UserPlus, UserRoundX, X } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { type MouseEvent, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import {
  type CustomerQuery,
  customerSearch,
  PAGE_SIZE,
  PERIOD,
  PICK_LIMIT,
  parseCustomerQuery,
  QUICK,
} from "@/lib/customer-query";
import { formatDay } from "@/lib/dates";
import { daysSince } from "@/lib/journey";
import { RESPONSIBLE, STAGE, type Stage } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import { customers as countCustomers, days } from "@/lib/plural";
import type { CustomerRow } from "@/server/domain/customers";
import { Block, Keys } from "@/ui/interactive";
import { spring } from "@/ui/motion";
import { Dialog } from "@/ui/overlays";
import { Button, EmptyState, Field, IconButton, Input, SearchInput, Select } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { dropView, keepView } from "./actions";
import { AssignDialog, type Assignee, type Assignment, candidates } from "./assign-dialog";
import { StageChip } from "./bits";
import styles from "./customers.module.css";
import { QuickView } from "./quick-view";

type Totals = { total: number; value: number; unowned: number; alerts: number };
type Props = {
  query: CustomerQuery;
  rows: CustomerRow[];
  matching: number;
  all: Totals;
  stages: Partial<Record<Stage, Totals>>;
  services: { id: string; name: string }[];
  /** for the filter; empty for employees, who only see their own */
  people: Assignee[];
  canAssign: boolean;
  views: { id: string; name: string; query: string }[];
};
const ALERTS: Partial<Record<Stage, string>> = {
  sales: "محتاج متابعة",
  operations: "متأخر",
  one_time: "متأخر",
  subscription: "ما اتجددش",
};

export function CustomerList({
  query: served,
  rows,
  matching,
  all,
  stages,
  services,
  people,
  canAssign,
  views,
}: Props) {
  const router = useRouter();
  const { run, toast } = useRun();
  const [loading, load] = useTransition();
  // Filters answer at once, and a second click builds on the first even while the list is still loading.
  const [query, setQuery] = useOptimistic(served);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Map<string, CustomerRow>>(new Map());
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [naming, setNaming] = useState(false);
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const search = useRef<HTMLInputElement>(null);

  const filtered = customerSearch(query);
  // What was asked for last. The search waits for the typing to rest, and by then `query` of that moment is old.
  const asked = useRef(query);
  asked.current = query;
  const visit = (to: string) => {
    const next = parseCustomerQuery(Object.fromEntries(new URLSearchParams(to)));
    asked.current = next;
    load(() => {
      setQuery(next);
      router.replace(`/customers${to}`, { scroll: false });
    });
  };
  const go = (change: Partial<CustomerQuery>) => visit(customerSearch(asked.current, change));

  // A saved view or the back button changes the search without anyone typing.
  useEffect(() => {
    if (search.current && document.activeElement !== search.current) search.current.value = query.q ?? "";
  }, [query.q]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a selection belongs to the list it was made in
  useEffect(() => setPicked(new Map()), [filtered]);

  const choose = (these: CustomerRow[], on: boolean) => {
    const next = new Map(picked);
    for (const r of these) on ? next.set(r.id, r) : next.delete(r.id);
    if (on && next.size > PICK_LIMIT)
      return toast(`تقدر تختار لحد ${countCustomers(PICK_LIMIT)} في المرة الواحدة.`, { bad: true });
    setPicked(next);
  };
  const everyPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const openRow = (e: MouseEvent, id: string) => {
    if (!(e.target as Element).closest("button, a, input, label")) setOpen(id);
  };
  const team = canAssign ? people : [];
  const exportHref = `/api/customers/export${picked.size ? `?ids=${[...picked.keys()].join(",")}` : filtered}`;
  const pages = Math.ceil(matching / PAGE_SIZE);
  const quick = query.stage ? QUICK[query.stage] : [];
  const sortable = (key: NonNullable<CustomerQuery["sort"]>, label: string) => (
    <button
      type="button"
      className={styles.sort}
      aria-pressed={query.sort === key}
      onClick={() => go({ sort: query.sort === key ? undefined : key })}
    >
      {label}
      {query.sort === key && <ArrowDown size={12} />}
    </button>
  );

  return (
    <>
      <Block className={`card ${styles.stages}`}>
        {([undefined, ...Object.keys(STAGE)] as (Stage | undefined)[]).map((stage) => {
          const t = (stage ? stages[stage] : all) ?? { total: 0, value: 0, unowned: 0, alerts: 0 };
          const warning = [
            t.unowned && `${t.unowned} بلا مسؤول`,
            stage && t.alerts && `${t.alerts} ${ALERTS[stage]}`,
          ].filter(Boolean);
          return (
            <button
              key={stage ?? "all"}
              type="button"
              aria-pressed={query.stage === stage}
              onClick={() => go({ stage })}
            >
              {query.stage === stage && <motion.span className={styles.pill} layoutId="stage" transition={spring} />}
              <small>{stage ? STAGE[stage] : "كل العملاء"}</small>
              <b className="num">{t.total}</b>
              <small className="num">{formatPounds(t.value)} ج.م</small>
              <em className={styles.warning}>{warning.join(" · ")}</em>
            </button>
          );
        })}
      </Block>

      <Block className="table-tools">
        <SearchInput
          ref={search}
          placeholder="اسم العميل أو رقم الموبايل"
          defaultValue={query.q}
          onChange={(e) => {
            const q = e.target.value.trim() || undefined;
            clearTimeout(typing.current);
            typing.current = setTimeout(() => go({ q }), 300);
          }}
        />
        {people.length > 0 && (
          <Select
            label="الموظف"
            value={query.owner ?? ""}
            onChange={(e) => go({ owner: e.target.value || undefined })}
            options={[["", "كل الموظفين"], ...people.map((p) => [p.id, p.name] as const)]}
          />
        )}
        <Select
          label="الخدمة"
          value={query.service ?? ""}
          onChange={(e) => go({ service: e.target.value || undefined })}
          options={[["", "كل الخدمات"], ...services.map((s) => [s.id, s.name] as const)]}
        />
        <Select
          label="تاريخ الصفقة"
          value={query.period ?? ""}
          onChange={(e) => go({ period: (e.target.value || undefined) as CustomerQuery["period"] })}
          options={[["", "أي وقت"], ...Object.entries(PERIOD)]}
        />
      </Block>

      <Block className={styles.chips}>
        {quick.length > 0 && (
          <Keys
            label="تصفية المرحلة"
            value={query.is ?? "all"}
            onChange={(is) => go({ is: is === "all" ? undefined : is })}
            options={[["all", "الكل"], ...quick]}
          />
        )}
        <Button aria-pressed={query.web === "1"} onClick={() => go({ web: query.web ? undefined : "1" })}>
          من الموقع
        </Button>
        <Button
          icon={UserRoundX}
          aria-pressed={query.unowned === "1"}
          onClick={() => go({ unowned: query.unowned ? undefined : "1" })}
        >
          بلا مسؤول
        </Button>
        {views.map((v) => (
          <span key={v.id} className={styles.view}>
            <Button icon={Bookmark} aria-pressed={v.query === filtered} onClick={() => visit(v.query)}>
              {v.name}
            </Button>
            <IconButton icon={X} label={`امسح العرض ${v.name}`} onClick={() => run(() => dropView(v.id))} />
          </span>
        ))}
        {filtered && !views.some((v) => v.query === filtered) && (
          <button type="button" className="link" onClick={() => setNaming(true)}>
            احفظ العرض ده
          </button>
        )}
        {filtered && (
          <button type="button" className="link" onClick={() => visit("")}>
            شيل الفلاتر
          </button>
        )}
        {matching > 0 && !picked.size && (
          <a className={`btn ${styles.export}`} href={exportHref} download>
            <Download size={15} />
            Excel
          </a>
        )}
      </Block>

      <Block className={`card table-card ${loading ? styles.busy : ""}`}>
        {rows.length ? (
          <table className="table">
            <thead>
              <tr>
                <th className={styles.check}>
                  <input
                    type="checkbox"
                    aria-label="اختار كل اللي في الصفحة"
                    checked={everyPicked}
                    // Only this page: what was picked on another one stays.
                    onChange={() => choose(rows, !everyPicked)}
                  />
                </th>
                <th>العميل</th>
                <th className="md">المرحلة</th>
                <th>المسؤول</th>
                <th className="md">{sortable("value", "قيمة الصفقة")}</th>
                <th className="md">{sortable("date", "تاريخ الصفقة")}</th>
                <th className="md">{sortable("ends", "نهاية الاشتراك")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const waiting = daysSince(r.stageSince);
                const own: Assignment = { customers: [r] };
                return (
                  <tr key={r.id} data-click onClick={(e) => openRow(e, r.id)}>
                    <td className={styles.check}>
                      <input
                        type="checkbox"
                        aria-label={`اختار ${r.name}`}
                        checked={picked.has(r.id)}
                        onChange={() => choose([r], !picked.has(r.id))}
                      />
                    </td>
                    <td>
                      <button type="button" className={styles.name} onClick={() => setOpen(r.id)}>
                        <strong>{r.name}</strong>
                        <small>
                          {r.source === "website" && "من الموقع · "}
                          {r.services.join("، ") || "من غير خدمة"}
                        </small>
                      </button>
                    </td>
                    <td className="md">
                      <StageChip stage={r.stage} />
                    </td>
                    <td>
                      {r.owner?.name ??
                        (RESPONSIBLE[r.stage] ? (
                          <span className="row wrap">
                            <small className={styles.warning}>
                              {waiting > 0 ? `مستني من ${days(waiting)}` : "بلا مسؤول"}
                            </small>
                            {candidates(team, own).length > 0 && (
                              <Button icon={UserPlus} onClick={() => setAssignment(own)}>
                                إسناد
                              </Button>
                            )}
                          </span>
                        ) : (
                          "—"
                        ))}
                    </td>
                    <td className="md num">{r.deal?.value ? formatPounds(r.deal.value) : "—"}</td>
                    <td className="md">{r.deal?.date ? formatDay(r.deal.date, true) : "—"}</td>
                    <td className="md">{r.endsOn ? formatDay(new Date(r.endsOn), true) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <EmptyState icon={FolderOpen} title={filtered ? "مفيش عملاء بالمواصفات دي" : "لسه مفيش عملاء عندك"}>
            {filtered ? "جرّب تشيل فلتر، أو تدوّر باسم تاني." : "أول ما عميل يتسند ليك هيظهر هنا."}
          </EmptyState>
        )}
        <div className="table-foot">
          <span>{countCustomers(matching)}</span>
          {pages > 1 && (
            <>
              <Button disabled={query.page <= 1} onClick={() => go({ page: query.page - 1 })}>
                السابق
              </Button>
              <span className="num" dir="ltr">
                {query.page} / {pages}
              </span>
              <Button disabled={query.page >= pages} onClick={() => go({ page: query.page + 1 })}>
                التالي
              </Button>
            </>
          )}
        </div>
      </Block>

      {picked.size > 0 && (
        <div className={styles.selected}>
          <strong>اخترت {countCustomers(picked.size)}</strong>
          {canAssign && (
            <Button primary icon={UserPlus} onClick={() => setAssignment({ customers: [...picked.values()] })}>
              إسناد
            </Button>
          )}
          <a className="btn" href={exportHref} download>
            <Download size={15} />
            Excel
          </a>
          <IconButton icon={X} label="إلغاء الاختيار" onClick={() => setPicked(new Map())} />
        </div>
      )}

      <QuickView ids={rows.map((r) => r.id)} id={open} show={setOpen} version={rows} />
      <AssignDialog
        assignment={assignment}
        people={team}
        close={() => setAssignment(null)}
        onDone={() => setPicked(new Map())}
      />
      <Dialog
        open={naming}
        onOpenChange={setNaming}
        icon={Bookmark}
        width={400}
        title="احفظ العرض"
        note="نفس الفلاتر بضغطة واحدة بعد كده"
        footer={
          <Button type="submit" form="view" primary>
            احفظ
          </Button>
        }
      >
        <form
          id="view"
          className="body"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name"));
            run(
              () => keepView({ name, query: filtered }),
              () => {
                setNaming(false);
                toast("العرض اتحفظ");
              },
            );
          }}
        >
          <Field label="اسم العرض">
            <Input name="name" required maxLength={40} placeholder="مثلًا: عملاء الموقع بلا مسؤول" />
          </Field>
        </form>
      </Dialog>
    </>
  );
}
