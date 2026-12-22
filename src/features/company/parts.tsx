import { CircleCheckBig, Hourglass } from "lucide-react";
import Link from "next/link";
import { formatDay } from "@/lib/dates";
import { SOURCE } from "@/lib/labels";
import { formatPounds } from "@/lib/money";
import { customers, deals, issues } from "@/lib/plural";
import { formatWait, growth, share } from "@/lib/span";
import type { CompanyFigures } from "@/server/domain/company";
import { Avatar, Chip, Delta, EmptyState } from "@/ui/primitives";
import styles from "./company.module.css";

/** Up or down from the stretch before. Says nothing when there was nothing before. */
export function Change({ now, before }: { now: number; before: number }) {
  const percent = growth(now, before);
  return percent === null || Math.abs(percent) < 0.05 ? null : <Delta value={percent} />;
}

const STEPS = [
  ["came", "عملاء دخلوا"],
  ["talked", "اتكلمنا معاهم"],
  ["offered", "خدوا عرض"],
  ["won", "اشتروا"],
  ["ready", "خلّصوا التجهيز"],
] as const;
/** Fewer than this and one customer more or less changes the picture */
const ENOUGH = 5;

export function Funnel({ funnel }: { funnel: CompanyFigures["funnel"] }) {
  const steps = STEPS.map(([key, label], i) => {
    const previous = STEPS[i - 1];
    return { key, label, count: funnel[key], step: previous ? share(funnel[key], funnel[previous[0]]) : null };
  });
  const lowest =
    funnel.came >= ENOUGH
      ? steps
          // Whoever is still being set up is not lost, so the last step is never the one to worry about.
          .filter(
            (s, i) =>
              s.key !== "ready" && s.step !== null && s.step < 100 && funnel[STEPS[i - 1]?.[0] ?? "came"] >= ENOUGH,
          )
          .sort((a, b) => (a.step ?? 0) - (b.step ?? 0))[0]
      : undefined;
  if (!funnel.came) {
    return (
      <EmptyState icon={CircleCheckBig} title="محدش دخل جديد في الفترة دي">
        أول ما عميل يتسجّل هيظهر هنا.
      </EmptyState>
    );
  }
  return (
    <ol className={styles.steps}>
      {steps.map((s) => (
        <li key={s.key} className={styles.step}>
          <div className="between">
            <span className="row">
              {s.label}
              {s === lowest && <Chip tone="warn">أكبر نزول</Chip>}
            </span>
            <span className="row">
              {s.step !== null && (
                <small>
                  <span className="num">{s.step}%</span> من اللي قبلها
                </small>
              )}
              <strong className="num">{s.count}</strong>
            </span>
          </div>
          <div className="bar">
            <i style={{ width: `${share(s.count, funnel.came)}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

const WAITS = [
  ["talk", "من التسجيل لأول تواصل", customers],
  ["win", "من التسجيل لحد ما يشتري", deals],
  ["ready", "التجهيز", customers],
  ["solved", "حل المشكلة التقنية", issues],
] as const;
export const Waits = ({ waits }: { waits: CompanyFigures["waits"] }) =>
  WAITS.map(([key, label, counted]) => {
    const wait = waits[key];
    return (
      <div key={key} className={styles.wait}>
        <span className="duo">
          <span>{label}</span>
          <small>{wait ? `محسوبة من ${counted(wait.count)}` : "مفيش في الفترة دي"}</small>
        </span>
        <strong>{wait ? formatWait(wait.ms) : "—"}</strong>
      </div>
    );
  });

const AT_MOST = 4;
export function Gone({ gone }: { gone: CompanyFigures["gone"] }) {
  if (!gone.length) {
    return (
      <EmptyState icon={CircleCheckBig} title="محدش ساب">
        كل اللي اشتراكه خلص في الفترة دي جدّد، أو مفيش حد خلص.
      </EmptyState>
    );
  }
  return (
    <>
      {gone.slice(0, AT_MOST).map((g) => (
        <Link key={g.id} className={styles.gone} href={`/customers/${g.customer.id}`}>
          <span className="between">
            <strong>{g.customer.name}</strong>
            <Chip tone={g.refused ? "bad" : "warn"}>{g.refused ? "رفض" : "لسه ما جدّدش"}</Chip>
          </span>
          <small>
            {g.plan} · {formatPounds(g.value)} ج.م · خلص {g.endsOn && formatDay(new Date(g.endsOn))}
          </small>
          {g.note && <small>«{g.note}»</small>}
        </Link>
      ))}
      {gone.length > AT_MOST && <small>و{customers(gone.length - AT_MOST)} كمان.</small>}
    </>
  );
}

export function Reasons({ reasons }: { reasons: CompanyFigures["reasons"] }) {
  const all = reasons.reduce((n, r) => n + r.count, 0);
  if (!all) {
    return (
      <EmptyState icon={CircleCheckBig} title="مفيش صفقات خسرت">
        في الفترة دي على الأقل.
      </EmptyState>
    );
  }
  return (
    <div className={styles.lines}>
      {reasons.map((r) => (
        <div key={r.name} className={styles.line}>
          <div className="between">
            <span>{r.name}</span>
            <small>
              {deals(r.count)} · <span className="num">{share(r.count, all)}%</span>
            </small>
          </div>
          <div className="bar">
            <i style={{ width: `${(r.count / all) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const Rate = ({ value }: { value: number | null }) =>
  value === null ? <small>—</small> : <span className="num">{value}%</span>;

export const Sources = ({ sources }: { sources: CompanyFigures["sources"] }) => (
  <table className="table">
    <thead>
      <tr>
        <th>المصدر</th>
        <th>دخلوا</th>
        <th>اشتروا</th>
        <th className="md">النسبة</th>
        <th>القيمة</th>
      </tr>
    </thead>
    <tbody>
      {sources.map((s) => (
        <tr key={s.source}>
          <td>{SOURCE[s.source]}</td>
          <td className="num">{s.came}</td>
          <td className="num">{s.won}</td>
          <td className="md">
            <Rate value={share(s.won, s.came)} />
          </td>
          <td className="num">{formatPounds(s.value)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

export const Sellers = ({ sellers }: { sellers: CompanyFigures["sellers"] }) => (
  <table className="table">
    <thead>
      <tr>
        <th>الموظف</th>
        <th>كسب</th>
        <th>خسر</th>
        <th className="md">النسبة</th>
        <th>القيمة</th>
      </tr>
    </thead>
    <tbody>
      {sellers.map((s) => (
        <tr key={s.id}>
          <td>
            <span className="row">
              <Avatar name={s.name ?? ""} />
              {s.name}
            </span>
          </td>
          <td className="num">{s.won}</td>
          <td className="num">{s.lost}</td>
          <td className="md">
            <Rate value={share(s.won, s.won + s.lost)} />
          </td>
          <td className="num">{formatPounds(s.value)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);
export const NoRows = () => (
  <EmptyState icon={Hourglass} title="لسه مفيش أرقام">
    جرّب فترة أطول.
  </EmptyState>
);
