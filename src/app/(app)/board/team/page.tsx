import type { Metadata } from "next";
import { Mates, Unowned } from "@/features/board/team";
import { requirePage } from "@/server/auth/session";
import { vacancies } from "@/server/domain/share";
import { crew } from "@/server/domain/team";
import { Block, Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "فريقي النهارده" };

export default async function TeamTodayPage() {
  const user = await requirePage("/board/team");
  const [team, free] = await Promise.all([crew(user), vacancies(user)]);
  const mine = free.filter((v) => v.by === "sharing");
  return (
    <Page>
      <PageHead title="فريقي النهارده" note="مين معاه إيه، ومين لسه ما بدأش يومه" />
      {mine.length > 0 && (
        <Block>
          <Unowned free={mine} />
        </Block>
      )}
      <Block className="stack">
        <Mates user={user} team={team} />
      </Block>
    </Page>
  );
}
