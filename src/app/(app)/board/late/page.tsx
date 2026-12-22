import type { Metadata } from "next";
import Link from "next/link";
import { LateTable } from "@/features/board/late";
import { things } from "@/lib/plural";
import { can } from "@/lib/policy";
import { requirePage } from "@/server/auth/session";
import { lateFor } from "@/server/domain/deadlines";
import { Block, Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "عدّى وقته" };

export default async function LatePage() {
  const user = await requirePage("/board/late");
  const { late, settled } = await lateFor(user);
  return (
    <Page>
      <PageHead
        title="عدّى وقته"
        note={`اللي فضل مستني أكتر من المسموح، بأيام الشغل بس${settled ? `. واتحل في آخر 30 يوم ${things(settled)}` : ""}`}
      >
        {can(user, "settings.manage") && (
          <Link className="btn" href="/team/settings">
            غيّر الحدود
          </Link>
        )}
      </PageHead>
      <Block className="card pad stack">
        <LateTable user={user} late={late} />
      </Block>
    </Page>
  );
}
