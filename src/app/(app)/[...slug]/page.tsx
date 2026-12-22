import { Hammer } from "lucide-react";
import { notFound } from "next/navigation";
import { visibleNav } from "@/lib/nav";
import { requireUser } from "@/server/auth/session";
import { Block, Page, PageHead } from "@/ui/interactive";
import { EmptyState } from "@/ui/primitives";

/** Stands in for planned pages. A real route file takes over as each phase lands. */
export default async function PlannedPage({ params }: PageProps<"/[...slug]">) {
  const href = `/${(await params).slug.join("/")}`;
  const page = visibleNav(await requireUser())
    .flatMap((s) => s.pages)
    .find((p) => p.href === href);
  if (!page?.phase) notFound();
  return (
    <Page>
      <PageHead title={page.label} />
      <Block className="card">
        <EmptyState icon={Hammer} title="الصفحة دي لسه بتتبني">
          هتوصل في المرحلة {page.phase} من الخطة.
        </EmptyState>
      </Block>
    </Page>
  );
}
