import type { Metadata } from "next";
import { Board } from "@/features/board/board";
import { requireUser } from "@/server/auth/session";
import { deskOf } from "@/server/desk";
import { dayOf, weekOfWork } from "@/server/domain/day";
import { latestEvents, stagesOf } from "@/server/domain/overview";

export const metadata: Metadata = { title: "لوحتي" };

export default async function BoardPage() {
  const user = await requireUser();
  const [day, week, latest, stages, { needs, prefs, clock }] = await Promise.all([
    dayOf(user),
    weekOfWork(user),
    latestEvents(user),
    stagesOf(user),
    deskOf(user),
  ]);
  return (
    <Board
      user={user}
      day={day}
      week={week}
      latest={latest}
      stages={stages}
      needs={needs}
      timer={clock.timer}
      summary={prefs.morningSummary !== false}
    />
  );
}
