import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { Talk } from "@/features/chat/talk";
import { requirePage } from "@/server/auth/session";
import { conversation } from "@/server/domain/chat";

const STEP = 40;
type Props = PageProps<"/chat/[id]">;

const load = cache(async (id: string, take: number, at?: string) => {
  const user = await requirePage("/chat");
  const talk = z.uuid().safeParse(id).success ? await conversation(user, id, { take, at }) : null;
  return talk ?? notFound();
});
async function asked({ params, searchParams }: Props) {
  const { take, at } = await searchParams;
  return [
    (await params).id,
    z.coerce.number().int().min(STEP).max(2000).catch(STEP).parse(take),
    z.uuid().optional().catch(undefined).parse(at),
  ] as const;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await load(...(await asked(props)))).title };
}

export default async function TalkPage(props: Props) {
  const [id, take, at] = await asked(props);
  // Another conversation starts from its own end, with its own unsent text.
  return <Talk key={`${id}${at ?? ""}`} talk={await load(id, take, at)} at={at} older={take + STEP} />;
}
