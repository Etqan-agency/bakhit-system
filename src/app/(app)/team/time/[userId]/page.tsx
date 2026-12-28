import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PersonWeekView, WeekSteps } from "@/features/time/week";
import { askedWeek, formatSpan } from "@/lib/time";
import { requirePage } from "@/server/auth/session";
import { weekOfPerson } from "@/server/domain/time";
import { Block, Page } from "@/ui/interactive";
import { Fact } from "@/ui/primitives";

export const metadata: Metadata = { title: "وقت موظف" };

export default async function PersonTimePage({ params, searchParams }: PageProps<"/team/time/[userId]">) {
  const user = await requirePage("/team/time");
  const { userId } = await params;
  const sunday = askedWeek((await searchParams).week);
  const week = z.uuid().safeParse(userId).success ? await weekOfPerson(user, userId, sunday) : null;
  if (!week) notFound();
  const latest = askedWeek(null);
  return (
    <Page>
      <Block className="head">
        <div>
          <Link className="link" href={`/team/time${sunday === latest ? "" : `?week=${sunday}`}`}>
            وقت الفريق
          </Link>
          <h1>{week.person.name}</h1>
        </div>
        <div className="tools">
          <WeekSteps path={`/team/time/${userId}`} sunday={sunday} latest={latest} />
        </div>
      </Block>
      <Block className="g2 facts">
        <Fact label="في الشغل">{formatSpan(week.total)}</Fact>
        <Fact label="على العملاء بالعدّاد">{formatSpan(week.timed)}</Fact>
      </Block>
      <PersonWeekView week={week} own={userId === user.id} />
    </Page>
  );
}
