import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { LeftChip } from "@/features/accounts/renewal";
import { Subscription } from "@/features/accounts/subscription";
import { Payments } from "@/features/collections/payments";
import { Reach, StageChip, Story } from "@/features/customers/bits";
import styles from "@/features/customers/customers.module.css";
import {
  Branches,
  Contacts,
  Files,
  FileTabs,
  FileTools,
  Gaps,
  Notes,
  Owners,
  Reminders,
  Services,
} from "@/features/customers/file";
import { Issues } from "@/features/operations/issues";
import { Tasks } from "@/features/operations/tasks";
import { Checklist } from "@/features/pipeline/checklist";
import { DealCard } from "@/features/pipeline/deal-card";
import { formatDay } from "@/lib/dates";
import { journey } from "@/lib/journey";
import { SOURCE, WORKING } from "@/lib/labels";
import { branches } from "@/lib/plural";
import { formatSpan } from "@/lib/time";
import { requireUser } from "@/server/auth/session";
import { deskOf } from "@/server/desk";
import { paymentsOf } from "@/server/domain/collections";
import { customerFile, customerFiles, customerStory } from "@/server/domain/customer-file";
import { listAssignees } from "@/server/domain/customers";
import { issuesOf, listSpecialists } from "@/server/domain/issues";
import { checklist } from "@/server/domain/onboarding";
import { listTemplates, tasksOf } from "@/server/domain/operations";
import { reportsOf } from "@/server/domain/reports";
import { dealChoices } from "@/server/domain/sales";
import { subscriptionsOf } from "@/server/domain/subscriptions";
import { spentOn } from "@/server/domain/time";
import { Block, Page } from "@/ui/interactive";
import Link from "@/ui/link";
import { Chip, Fact, StageProgress } from "@/ui/primitives";

const load = cache(async (id: string) => {
  const user = await requireUser();
  const file = z.uuid().safeParse(id).success ? await customerFile(user, id) : null;
  return file ? { user, file } : notFound();
});
const STEP = 50;

export async function generateMetadata({ params }: PageProps<"/customers/[id]">): Promise<Metadata> {
  return { title: (await load((await params).id)).file.name };
}

export default async function CustomerPage({ params, searchParams }: PageProps<"/customers/[id]">) {
  const { user, file } = await load((await params).id);
  const search = await searchParams;
  const worked = WORKING.includes(file.stage) || file.stage === "done";
  const paying = file.deal?.column === "won" && file.abilities.payments;
  const tab = z
    .enum([
      "overview",
      "branches",
      "files",
      "story",
      ...(file.onboarding ? (["onboarding"] as const) : []),
      ...(worked ? (["tasks", "issues"] as const) : []),
      ...(paying ? (["payments"] as const) : []),
      ...(file.term ? (["subscription"] as const) : []),
    ])
    .catch("overview")
    .parse(search.tab);
  const take = z.coerce.number().int().min(STEP).max(2000).catch(STEP).parse(search.take);
  const [
    { clock },
    spent,
    people,
    files,
    story,
    requirements,
    choices,
    payments,
    tasks,
    templates,
    issues,
    specialists,
    terms,
    reports,
  ] = await Promise.all([
    deskOf(user),
    file.abilities.assign ? spentOn(file.id) : [],
    file.abilities.assign ? listAssignees(user) : [],
    customerFiles(file.id),
    customerStory(file.id, tab === "story" ? take + 1 : 5),
    tab === "onboarding" ? checklist(file.id) : [],
    dealChoices(),
    paying ? paymentsOf(user, file.id) : [],
    tab === "tasks" ? tasksOf(file.id) : { open: [], done: [], finished: 0 },
    tab === "tasks" ? listTemplates() : [],
    tab === "issues" ? issuesOf(file.id) : [],
    tab === "issues" ? listSpecialists() : [],
    tab === "subscription" ? subscriptionsOf(file.id) : null,
    tab === "subscription" ? reportsOf(user, file.id) : [],
  ]);
  const left = file.daysLeft;
  return (
    <Page>
      <Block className="head">
        <div>
          <Link className="link" href="/customers">
            كل العملاء
          </Link>
          <div className={styles.title}>
            <h1>{file.name}</h1>
            <StageChip stage={file.stage} />
            {file.deal?.plan && <Chip>{file.deal.plan}</Chip>}
            {left !== null && <LeftChip left={left} urgency={file.urgency} />}
          </div>
          <p>
            {branches(file.branches.length)} · جه من {SOURCE[file.source]}
          </p>
        </div>
        <div className="tools">
          <FileTools
            file={file}
            me={user.id}
            timing={clock.timer?.customer.id === file.id ? clock.timer.startedAt : null}
          />
        </div>
      </Block>
      <div className="split">
        {/* A fixed column, so that the row of tabs scrolls on phones and does not stretch the page. */}
        <div className="stack" style={{ gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
          <Block className="card pad stack">
            <StageProgress {...journey(file.stage)} />
            <div className={styles.next}>
              <small>الخطوة التالية</small>
              <strong>{file.nextStep}</strong>
            </div>
            {file.primary && <Reach contact={file.primary} />}
          </Block>
          <Block>
            <FileTabs
              id={file.id}
              tab={tab}
              counts={{
                payments: paying ? payments.filter((p) => !p.receivedAt).length : undefined,
                onboarding: file.onboarding?.missing,
                subscription: file.term ? (file.urgency === "calm" ? 0 : 1) : undefined,
                tasks: worked ? file.tasks.open : undefined,
                issues: worked ? file.issues.open : undefined,
                branches: file.branches.length,
                files: files.length,
              }}
            />
          </Block>
          {tab === "overview" && (
            <>
              {file.gaps.length > 0 && (
                <Block className="card pad">
                  <Gaps file={file} fixPhone={search.fix === "phone"} />
                </Block>
              )}
              {file.request && (
                <Block className="card pad stack">
                  <div className="between">
                    <h2>طلب الموقع</h2>
                    <small>{formatDay(file.request.at, true)}</small>
                  </div>
                  {file.request.message && <p style={{ whiteSpace: "pre-line" }}>{file.request.message}</p>}
                  <div className="g2">
                    {file.request.service && <Fact label="الخدمة">{file.request.service}</Fact>}
                    {file.request.branches?.length ? (
                      <Fact label={branches(file.request.branches.length)}>
                        {file.request.branches.map((b) => [b.name, b.city].filter(Boolean).join("، ")).join(" · ")}
                      </Fact>
                    ) : null}
                    {file.request.email && (
                      <Fact label="البريد">
                        <bdi>{file.request.email}</bdi>
                      </Fact>
                    )}
                  </div>
                </Block>
              )}
              <Block className="card pad stack">
                <div className="between">
                  <h2>آخر اللي حصل</h2>
                  <Link className="link" href={`/customers/${file.id}?tab=story`}>
                    القصة الكاملة
                  </Link>
                </div>
                <Story entries={story} />
              </Block>
            </>
          )}
          {tab === "onboarding" && (
            <Block className="card pad">
              <Checklist file={file} requirements={requirements} />
            </Block>
          )}
          {tab === "tasks" && (
            <Block className="card pad">
              <Tasks file={file} tasks={tasks} templates={templates} />
            </Block>
          )}
          {tab === "issues" && (
            <Block className="card pad">
              <Issues file={file} issues={issues} specialists={specialists} />
            </Block>
          )}
          {tab === "payments" && (
            <Block className="card pad">
              <Payments payments={payments} />
            </Block>
          )}
          {terms && (
            <Block className="card pad">
              <Subscription file={file} terms={terms} reports={reports} choices={choices} />
            </Block>
          )}
          {tab === "branches" && (
            <Block className="card pad stack">
              <Branches file={file} />
            </Block>
          )}
          {tab === "files" && (
            <Block className="card pad">
              <Files file={file} files={files} />
            </Block>
          )}
          {tab === "story" && (
            <Block className="card pad stack">
              <h2>القصة الكاملة</h2>
              <Story entries={story.slice(0, take)} />
              {story.length > take && (
                <Link className="btn" scroll={false} href={`/customers/${file.id}?tab=story&take=${take + STEP}`}>
                  الأقدم
                </Link>
              )}
            </Block>
          )}
        </div>
        <div className="stack" style={{ gap: 12 }}>
          <Block className="card pad stack">
            <Owners file={file} people={people} />
          </Block>
          <Block className="card pad stack">
            <Contacts file={file} />
          </Block>
          <Block className="card pad stack">
            <DealCard file={file} choices={choices} />
          </Block>
          <Block className="card pad">
            <Services file={file} />
          </Block>
          {spent.length > 0 && (
            <Block className="card pad stack">
              <div className="between">
                <h2>الوقت اللي أخده</h2>
                <strong>{formatSpan(spent.reduce((n, p) => n + p.ms, 0))}</strong>
              </div>
              {spent.map((p) => (
                <div key={p.id} className="between">
                  <span>{p.name}</span>
                  <small>{formatSpan(p.ms)}</small>
                </div>
              ))}
            </Block>
          )}
          {file.reminders.length > 0 && (
            <Block className="card pad stack">
              <Reminders file={file} />
            </Block>
          )}
          {file.notes.length > 0 && (
            <Block className="card pad stack">
              <Notes notes={file.notes} />
            </Block>
          )}
        </div>
      </div>
    </Page>
  );
}
