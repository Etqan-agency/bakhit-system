import type { Metadata } from "next";
import { OnboardingBoard } from "@/features/pipeline/onboarding-board";
import { requirePage } from "@/server/auth/session";
import { listAssignees } from "@/server/domain/customers";
import { onboardingBoard } from "@/server/domain/onboarding";
import { Page, PageHead } from "@/ui/interactive";

export const metadata: Metadata = { title: "الاستلام والتجهيز" };

export default async function OnboardingPage({ searchParams }: PageProps<"/pipeline/onboarding">) {
  const user = await requirePage("/pipeline/onboarding");
  const all = (await searchParams).closed === "all";
  const leads = user.level === "gm" || user.level === "dept_manager";
  const [cards, people] = await Promise.all([onboardingBoard(user, { all }), leads ? listAssignees(user) : []]);
  return (
    <Page>
      <PageHead title="الاستلام والتجهيز" note="كل صفقة رابحة بتوصل هنا. أول واحد يستلمها بتبقى معاه" />
      <OnboardingBoard cards={cards} people={people} all={all} />
    </Page>
  );
}
