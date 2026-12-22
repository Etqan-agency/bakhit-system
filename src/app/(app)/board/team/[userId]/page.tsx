import { ArrowRight, Eye } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Board } from "@/features/board/board";
import styles from "@/features/board/board.module.css";
import { requirePage } from "@/server/auth/session";
import { deskOf } from "@/server/desk";
import { dayOf, weekOfWork } from "@/server/domain/day";
import { latestEvents, stagesOf } from "@/server/domain/overview";
import { viewBoard } from "@/server/domain/team";
import { DomainError } from "@/server/errors";

export const metadata: Metadata = { title: "لوحة موظف" };

/** Exactly what the employee sees, with every button off. Opening it is recorded. */
export default async function EmployeeBoardPage({ params }: PageProps<"/board/team/[userId]">) {
  const user = await requirePage("/board/team");
  const id = z.uuid().safeParse((await params).userId);
  if (!id.success) notFound();
  const person = await viewBoard(user, id.data).catch((error) => {
    if (error instanceof DomainError) notFound();
    throw error;
  });
  const [day, week, latest, stages, { needs, prefs }] = await Promise.all([
    dayOf(person),
    weekOfWork(person),
    latestEvents(person),
    stagesOf(person),
    deskOf(person),
  ]);
  return (
    <>
      <div className={styles.viewing} role="status">
        <span className="row">
          <Eye size={17} />
          <span>
            <strong>دي لوحة {person.name} زي ما بتظهر عنده.</strong> <small>للعرض بس، وفتحها متسجّل.</small>
          </span>
        </span>
        <Link className="btn" href="/board/team">
          <ArrowRight size={15} />
          رجوع لفريقي
        </Link>
      </div>
      <fieldset disabled className={styles.asTheySee}>
        <Board
          timer={null}
          user={person}
          day={day}
          week={week}
          latest={latest}
          stages={stages}
          // What was said in a chat stays between those who are in it.
          needs={needs.map((n) =>
            n.href.startsWith("/chat/") ? { ...n, title: "رسالة في محادثة", href: "/chat" } : n,
          )}
          summary={prefs.morningSummary !== false}
          watching
        />
      </fieldset>
    </>
  );
}
