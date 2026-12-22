import { History, PackageCheck, ShoppingBag, Wrench } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BoardNotes } from "@/features/customers/board-notes";
import { Notices } from "@/features/operations/notices";
import { formatWeekday, greeting, timeAgo } from "@/lib/dates";
import { describeEvent } from "@/lib/events";
import { STAGE, type Stage } from "@/lib/labels";
import { requireUser } from "@/server/auth/session";
import { notesFor } from "@/server/domain/customer-file";
import { unreadNotices } from "@/server/domain/notices";
import { overview } from "@/server/domain/overview";
import { Block, Page } from "@/ui/interactive";
import { Metric } from "@/ui/metric";
import { EmptyState, Pit, Progress } from "@/ui/primitives";

export const metadata: Metadata = { title: "لوحتي" };

export default async function BoardPage() {
  const user = await requireUser();
  const [{ byStage, latest }, notes, notices] = await Promise.all([
    overview(user),
    notesFor(user),
    unreadNotices(user),
  ]);
  const count = (...stages: Stage[]) => stages.reduce((sum, s) => sum + (byStage[s] ?? 0), 0);
  const total = count("sales", "onboarding", "operations", "subscription", "one_time", "done");
  return (
    <Page>
      <Block className="banner">
        {/* biome-ignore lint/performance/noImgElement: a decorative SVG gains nothing from the image optimiser */}
        <img className="burst" src="/spiral.svg" alt="" />
        <Image
          src="/banner-art.webp"
          alt=""
          width={420}
          height={420}
          priority
          sizes="260px"
          style={{ width: "auto" }}
        />
        <div>
          <h1>
            {greeting()} يا {user.name.split(" ")[0]}
          </h1>
          <p>
            {formatWeekday(new Date())} · {total ? `${total} عميل تحت عينك` : "لسه مفيش عملاء عندك"}
          </p>
          <div className="row">
            <Link className="btn" href="/customers">
              افتح العملاء
            </Link>
          </div>
        </div>
      </Block>
      {notes.length > 0 && (
        <Block className="card pad stack">
          <BoardNotes notes={notes} />
        </Block>
      )}
      {notices.length > 0 && (
        <Block className="card pad stack">
          <Notices notices={notices} />
        </Block>
      )}
      <div className="g3 metrics">
        <Block>
          <Metric icon={ShoppingBag} label="في المبيعات" value={count("sales")} note="عملاء لسه ما اتقفلوش" />
        </Block>
        <Block>
          <Metric icon={PackageCheck} label="في التجهيز" value={count("onboarding")} note="صفقات رابحة بتتجهّز" />
        </Block>
        <Block>
          <Metric
            icon={Wrench}
            label="شغّالين"
            value={count("operations", "subscription", "one_time")}
            note="تشغيل واشتراكات"
          />
        </Block>
      </div>
      <div className="split">
        <Block className="card pad stack">
          <h2>آخر اللي حصل</h2>
          {latest.map((e) => (
            <div key={e.id} className="searchline">
              <Pit icon={History} />
              <span className="duo">
                <strong>{e.customer}</strong>
                <small>
                  {e.actor ?? "السيستم"} · {describeEvent(e.type, e.data)}
                </small>
              </span>
              <small>{timeAgo(e.at)}</small>
            </div>
          ))}
          {!latest.length && (
            <EmptyState icon={History} title="هادي لحد دلوقتي">
              أول ما يحصل حاجة على عملاءك هتظهر هنا.
            </EmptyState>
          )}
        </Block>
        <Block className="card pad stack">
          <h2>العملاء حسب المرحلة</h2>
          {(Object.keys(STAGE) as Stage[]).map((s) => (
            <div key={s} className="area">
              <span className="between">
                <strong>{STAGE[s]}</strong>
                <span className="num">{count(s)}</span>
              </span>
              <Progress label={STAGE[s]} value={total ? (count(s) / total) * 100 : 0} />
            </div>
          ))}
        </Block>
      </div>
    </Page>
  );
}
