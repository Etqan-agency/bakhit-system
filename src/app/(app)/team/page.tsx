import type { Metadata } from "next";
import styles from "@/features/board/board.module.css";
import { LoadTable } from "@/features/board/team";
import { requirePage } from "@/server/auth/session";
import { byDepartment, crew } from "@/server/domain/team";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Chip } from "@/ui/primitives";

export const metadata: Metadata = { title: "شغل الفريق" };

export default async function TeamWorkPage() {
  const user = await requirePage("/team");
  const team = await crew(user);
  const departments = byDepartment(team);
  return (
    <Page>
      <PageHead title="شغل الفريق" note="الحمل = العملاء اللي معاه + المهام المفتوحة + المشكلات المفتوحة" />
      <div className="g3">
        {departments.map((d) => (
          <Block key={d.name} className="card pad stack">
            <div className="between">
              <h2>{d.name}</h2>
              {d.late > 0 ? <Chip tone="bad">{d.late} متأخر</Chip> : <Chip tone="good">مفيش متأخر</Chip>}
            </div>
            <div className={styles.figures}>
              <div>
                <b className="num">{d.people}</b>
                <small>في القسم</small>
              </div>
              <div>
                <b className="num">{d.customers}</b>
                <small>عملاء</small>
              </div>
              <div>
                <b className="num">{d.open}</b>
                <small>شغل مفتوح</small>
              </div>
            </div>
          </Block>
        ))}
      </div>
      <Block className="card table-card">
        <LoadTable team={[...team].sort((a, b) => b.load - a.load)} />
      </Block>
    </Page>
  );
}
