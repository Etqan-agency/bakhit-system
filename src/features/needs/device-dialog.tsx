"use client";
import { BellRing, Share, SquarePlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { prefs } from "@/features/board/actions";
import { Switch } from "@/ui/interactive";
import { Dialog } from "@/ui/overlays";
import { Button, Chip, Skeleton } from "@/ui/primitives";
import { useRun } from "@/ui/use-run";
import { tryPushDevice } from "./actions";
import { type DeviceState, deviceState, endpointHere, turnOff, turnOn } from "./device";

type Props = { userId: string; pushKey: string; anytime: boolean };

/** "الإشعارات": whether this phone or computer is told while the system is closed */
export function DeviceDialog({ open, close, ...rest }: Props & { open: boolean; close: () => void }) {
  return (
    <Dialog open={open} onOpenChange={close} icon={BellRing} width={460} title="الإشعارات والسيستم مقفول">
      <div className="body">
        <Settings {...rest} />
      </div>
    </Dialog>
  );
}

const EXPLAIN: Record<DeviceState, string> = {
  on: "اللي يحتاجك والرسايل الخاصة بيوصلوا هنا حتى لو السيستم مقفول.",
  off: "شغّلها عشان اللي يحتاجك والرسايل الخاصة يوصلوا على الجهاز ده والسيستم مقفول.",
  denied: "المتصفح رافض الإشعارات من السيستم. اسمح بيها من إعدادات الموقع في المتصفح، وبعدها افتح هنا تاني.",
  install: "الآيفون بيوصّل الإشعارات للي على الشاشة الرئيسية بس. ضيف السيستم هناك الأول:",
  unsupported: "المتصفح ده مش بيدعمها. افتح السيستم من Chrome أو Safari.",
};

function Settings({ userId, pushKey, anytime }: Props) {
  const { run, busy, toast } = useRun();
  const [state, setState] = useState<DeviceState | null>(null);
  const look = useCallback(() => {
    deviceState(userId).then(setState);
  }, [userId]);
  useEffect(look, [look]);

  if (!state) return <Skeleton height={62} />;
  const start = () =>
    run(
      () =>
        turnOn(userId, pushKey).then((r) => {
          look();
          return r.ok ? { ok: true as const, data: undefined } : r;
        }),
      () => toast("الإشعارات اشتغلت على الجهاز ده"),
    );
  const stop = () =>
    run(
      () => turnOff().then(() => ({ ok: true as const, data: undefined })),
      () => {
        look();
        toast("الإشعارات وقفت على الجهاز ده");
      },
    );
  return (
    <>
      <div className="setting">
        <span className="duo">
          <strong>الجهاز ده {state === "on" && <Chip tone="good">شغالة</Chip>}</strong>
          <small>{EXPLAIN[state]}</small>
        </span>
        {state === "off" && (
          <Button primary icon={BellRing} disabled={busy} onClick={start}>
            {/* The first time a browser introduces itself to its service this can take half a minute. */}
            {busy ? "بتتشغّل…" : "شغّلها"}
          </Button>
        )}
      </div>
      {state === "install" && (
        <ol className="stack" style={{ margin: 0, padding: 0 }}>
          <li className="row">
            <Share size={17} /> دوس على زرار المشاركة في المتصفح
          </li>
          <li className="row">
            <SquarePlus size={17} /> اختار «إضافة إلى الشاشة الرئيسية»
          </li>
          <li className="row">
            <BellRing size={17} /> افتح السيستم من الأيقونة الجديدة، وارجع هنا
          </li>
        </ol>
      )}
      {state === "on" && (
        <>
          <div className="g2">
            <Button
              disabled={busy}
              onClick={() =>
                run(
                  async () => tryPushDevice(await endpointHere()),
                  () => toast("اتبعتت تجربة. لو ما ظهرتش، راجع إعدادات الإشعارات في الجهاز."),
                )
              }
            >
              ابعت تجربة
            </Button>
            <Button disabled={busy} onClick={stop}>
              وقّفها هنا
            </Button>
          </div>
          <div className="setting">
            <span className="duo">
              <strong>بره وقت الشغل كمان</strong>
              <small>من غيرها، اللي يوصل بالليل أو في الإجازة يستنى لأول صباح شغل.</small>
            </span>
            <Switch
              label="بره وقت الشغل كمان"
              checked={anytime}
              onChange={(on) => run(() => prefs({ pushAnytime: on }))}
            />
          </div>
        </>
      )}
    </>
  );
}
