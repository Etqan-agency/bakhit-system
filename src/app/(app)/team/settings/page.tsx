import type { Metadata } from "next";
import { CatalogList, FollowUpDays } from "@/features/settings/catalog";
import { Deadlines } from "@/features/settings/deadlines";
import styles from "@/features/settings/settings.module.css";
import { CATALOG, type CatalogName } from "@/lib/catalog";
import { requirePage } from "@/server/auth/session";
import { catalog } from "@/server/domain/catalog";
import { deadlineSettings } from "@/server/domain/deadlines";
import { followUpAfter } from "@/server/domain/settings";
import { Block, Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "إعدادات السيستم" };

export default async function SettingsPage() {
  const user = await requirePage("/team/settings");
  const [lists, days, rules] = await Promise.all([catalog(user), followUpAfter(), deadlineSettings()]);
  return (
    <Page>
      <PageHead
        title="إعدادات السيستم"
        note="مفيش حاجة بتتمسح: اللي توقفه بيختفي من الاختيارات الجديدة، والقديم بيفضل زي ما هو"
      />
      <Block className="card pad">
        <div className="between">
          <span className="duo">
            <strong>«تحتاج متابعة»</strong>
            <small>الصفقة بتظهر كده بعد كام يوم من غير تواصل</small>
          </span>
          <FollowUpDays value={days} />
        </div>
      </Block>
      <Block className="card pad">
        <Deadlines rules={rules} />
      </Block>
      <div className={styles.lists}>
        {(Object.keys(CATALOG) as CatalogName[]).map((name) => (
          <Block key={name} className="card pad">
            <CatalogList list={name} entries={lists[name]} />
          </Block>
        ))}
      </div>
    </Page>
  );
}
