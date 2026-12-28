import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonWeekView, WeekSteps } from "@/features/time/week";
import { askedWeek, formatSpan } from "@/lib/time";
import { requirePage } from "@/server/auth/session";
import { weekOfPerson } from "@/server/domain/time";
import { Block, Page, PageHead } from "@/ui/interactive";
import { Fact } from "@/ui/primitives";

export const metadata: Metadata = { title: "وقتي" };

export default async function MyTimePage({ searchParams }: PageProps<"/board/time">) {
  const user = await requirePage("/board/time");
  const sunday = askedWeek((await searchParams).week);
  const week = await weekOfPerson(user, user.id, sunday);
  if (!week) notFound();
  return (
    <Page>
      <PageHead title="وقتي" note="بيتسجّل اللي بتبدأه بإيدك بس. إنت ومديرك اللي شايفين الأرقام دي">
        <WeekSteps path="/board/time" sunday={sunday} latest={askedWeek(null)} />
      </PageHead>
      <Block className="g2 facts">
        <Fact label="في الشغل">{formatSpan(week.total)}</Fact>
        <Fact label="على العملاء بالعدّاد">{formatSpan(week.timed)}</Fact>
      </Block>
      <PersonWeekView week={week} own />
    </Page>
  );
}
