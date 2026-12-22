"use client";
import { AnimatePresence, motion } from "motion/react";
import { Dialog as Radix } from "radix-ui";
import { useLayoutEffect, useState } from "react";
import { spring } from "../motion";
import { Button } from "../primitives";
import styles from "./tour.module.css";

const STEPS = [
  { at: null, title: "أهلًا بيك", text: "نص دقيقة نوريك فيها الأماكن اللي هتستخدمها كل يوم." },
  {
    at: "section[aria-label='الآن']",
    title: "الآن",
    text: "أهم حاجة تعملها دلوقتي، وليه هي بالذات. خلّصها والتانية تظهر لوحدها.",
  },
  { at: ".rail", title: "الأقسام", text: "كل شغلك من هنا: لوحتك، العملاء، المسار، والمحادثات." },
  {
    at: ".topbar .search",
    title: "البحث",
    text: "اكتب اسم عميل أو رقم موبايله أو اسم صفحة، من أي مكان. الاختصار Ctrl K.",
  },
  {
    at: ".topbar [aria-label='تسجيل سريع']",
    title: "تسجيل سريع",
    text: "كلّمت عميل؟ سجّلها في ثانيتين من غير ما تفتح ملفه. الاختصار حرف N.",
  },
  {
    at: ".topbar [aria-label^='وقتي']",
    title: "وقتي",
    text: "سجّل أول ما تبدأ وإنت ماشي. ومن ملف أي عميل تقدر تشغّل عدّاد على شغله.",
  },
  {
    at: ".topbar [aria-label^='يحتاجك']",
    title: "الجرس",
    text: "كل اللي مستني رد أو قرار منك، وتقدر تأجّله لوقت يناسبك.",
  },
  { at: ".topbar .profile", title: "حسابك", text: "حالتك، حجم الخط، المظهر، والجولة دي لو حبيت تعيدها." },
] as const;
const GAP = 6;
const CARD = 330;
type Spot = { x: number; y: number; w: number; h: number };

/** "جولة تعريفية": lights up one place at a time. A step whose place is not on the screen is skipped. */
export function Tour({ open, close }: { open: boolean; close: () => void }) {
  return (
    <Radix.Root open={open} onOpenChange={close}>
      <AnimatePresence>{open && <Steps close={close} />}</AnimatePresence>
    </Radix.Root>
  );
}

function Steps({ close }: { close: () => void }) {
  const [steps] = useState(() => STEPS.filter((s) => !s.at || document.querySelector(s.at)));
  const [i, setI] = useState(0);
  const [spot, setSpot] = useState<Spot | null>(null);
  const step = steps[i];
  useLayoutEffect(() => {
    const target = step?.at ? document.querySelector(step.at) : null;
    target?.scrollIntoView({ block: "center" });
    const measure = () => {
      if (!target) return setSpot(null);
      const b = target.getBoundingClientRect();
      setSpot({ x: b.x - GAP, y: b.y - GAP, w: b.width + GAP * 2, h: b.height + GAP * 2 });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [step]);
  if (!step) return null;

  const { innerWidth: vw, innerHeight: vh } = window;
  const width = Math.min(CARD, vw - 24);
  const clamp = (n: number, most: number) => Math.max(12, Math.min(n, most));
  // Under the place, above it when there is no room, beside it when it is a tall one.
  const tall = spot && spot.h > spot.w * 2;
  const card = !spot
    ? { x: (vw - width) / 2, y: vh * 0.36 }
    : tall
      ? { x: clamp(spot.x - width - 14, vw - width - 12), y: clamp(spot.y + spot.h / 2 - 90, vh - 200) }
      : {
          x: clamp(spot.x + spot.w / 2 - width / 2, vw - width - 12),
          y: spot.y + spot.h + 200 < vh ? spot.y + spot.h + 12 : clamp(spot.y - 190, vh - 200),
        };
  const last = i === steps.length - 1;
  return (
    <Radix.Portal forceMount>
      <motion.div
        className={styles.spot}
        initial={{ opacity: 0 }}
        animate={{
          opacity: 1,
          left: spot?.x ?? vw / 2,
          top: spot?.y ?? vh / 2,
          width: spot?.w ?? 0,
          height: spot?.h ?? 0,
        }}
        exit={{ opacity: 0 }}
        transition={spring}
      />
      <Radix.Content asChild forceMount aria-describedby={undefined} onPointerDownOutside={(e) => e.preventDefault()}>
        <motion.div
          className={`dialog ${styles.card}`}
          style={{ width }}
          initial={{ opacity: 0, ...card }}
          animate={{ opacity: 1, ...card }}
          exit={{ opacity: 0 }}
          transition={spring}
        >
          <Radix.Title>{step.title}</Radix.Title>
          <p>{step.text}</p>
          <div className="between">
            <small>
              <span className="num">{i + 1}</span> من <span className="num">{steps.length}</span>
            </small>
            <span className="row">
              {!last && <Button onClick={close}>تخطّي</Button>}
              <Button primary onClick={() => (last ? close() : setI(i + 1))}>
                {last ? "يلا نبدأ" : "اللي بعده"}
              </Button>
            </span>
          </div>
        </motion.div>
      </Radix.Content>
    </Radix.Portal>
  );
}
