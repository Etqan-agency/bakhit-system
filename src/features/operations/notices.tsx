"use client";
import { BellRing, Check } from "lucide-react";
import Link from "next/link";
import { timeAgo } from "@/lib/dates";
import { describeNotice, noticeTab } from "@/lib/notices";
import type { UnreadNotice } from "@/server/domain/notices";
import { Button, Pit } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { seen } from "./actions";

/** On the board until the bell arrives */
export function Notices({ notices }: { notices: UnreadNotice[] }) {
  const { run, busy } = useRun();
  return (
    <>
      <h2>حصل في شغلك</h2>
      {notices.map((n) => (
        <div key={n.id} className="stat-row wrap">
          <Pit icon={BellRing} />
          <span className="duo">
            <strong>{describeNotice(n.type, n.data)}</strong>
            <small>
              <Link className="link" href={`/customers/${n.customerId}?tab=${noticeTab(n.type)}`}>
                {n.customer}
              </Link>{" "}
              · {timeAgo(n.at)}
            </small>
          </span>
          <Button icon={Check} disabled={busy} onClick={() => run(() => seen(n.id))}>
            شفتها
          </Button>
        </div>
      ))}
    </>
  );
}
