"use client";
import {
  type CollisionDetection,
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./board.module.css";
import { rise, spring, still } from "./motion";
import { Button } from "./primitives";

export type Lane<K extends string> = { key: K; title: string; note?: ReactNode; empty: string };
type Props<K extends string, T extends { id: string }> = {
  lanes: Lane<K>[];
  items: T[];
  laneOf: (item: T) => K;
  render: (item: T) => ReactNode;
  /** Where this card may go. An empty list keeps it in place. */
  targets: (item: T) => K[];
  onMove: (item: T, to: K) => void;
  onOpen?: (item: T) => void;
};

const AT_ONCE = 30;
/** The lane under the pointer, or the nearest overlap when the pointer is in a gap */
const underPointer: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length ? within : rectIntersection(args);
};
/** Moving by keyboard or screen reader happens through each card's menu, so dragging has nothing to announce. */
const silent = {
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
  screenReaderInstructions: { draggable: "" },
};

/** A card that moves is drawn again in its new lane. Whoever moved it with the keyboard goes on from there. */
function useFocusAlong() {
  const last = useRef<string | null>(null);
  const focused = useCallback((id: string) => {
    last.current = id;
  }, []);
  const gone = useCallback((id: string) => {
    if (last.current !== id || document.activeElement !== document.body) return;
    const again = document.querySelector(`[data-card="${id}"]`);
    const button = again?.querySelector<HTMLElement>("[aria-haspopup=menu]") ?? again?.querySelector("button");
    button?.focus({ preventScroll: true });
    // After a click the page stays where it is.
    if (button?.matches(":focus-visible")) button.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  return { focused, gone };
}

/** How near to the edge a held card moves the board along, and by how much in every frame */
const EDGE = 56;
const STEP = 9;
/** dnd-kit does this only from left to right: here the board begins at 0 and goes below it. */
function useEdgeScroll(lifted: boolean) {
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = board.current;
    if (!lifted || !el || el.scrollWidth <= el.clientWidth) return;
    let x: number | null = null;
    let frame = 0;
    const follow = (e: globalThis.MouseEvent | TouchEvent) => {
      x = "touches" in e ? (e.touches[0]?.clientX ?? null) : e.clientX;
    };
    const tick = () => {
      const { left, right } = el.getBoundingClientRect();
      if (x !== null && x < Math.max(left, 0) + EDGE) el.scrollLeft -= STEP;
      else if (x !== null && x > Math.min(right, window.innerWidth) - EDGE) el.scrollLeft += STEP;
      frame = requestAnimationFrame(tick);
    };
    window.addEventListener("mousemove", follow);
    window.addEventListener("touchmove", follow, { passive: true });
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("mousemove", follow);
      window.removeEventListener("touchmove", follow);
      cancelAnimationFrame(frame);
    };
  }, [lifted]);
  return board;
}

/** Lanes of cards that glide to their new place, whether they were dragged, moved by a button or by a colleague. */
export function Board<K extends string, T extends { id: string }>(props: Props<K, T>) {
  const { lanes, items, laneOf, render, targets, onMove, onOpen } = props;
  const [lifted, setLifted] = useState<T | null>(null);
  const [dropped, setDropped] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const along = useFocusAlong();
  const board = useEdgeScroll(lifted !== null);
  // A few pixels tell a drag from a click; on a phone, a short hold tells it from scrolling.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const allowed = lifted ? targets(lifted) : null;
  return (
    <DndContext
      id="board"
      sensors={sensors}
      collisionDetection={underPointer}
      autoScroll={{ threshold: { x: 0, y: 0.2 } }}
      accessibility={silent}
      onDragStart={({ active }) => setLifted(items.find((i) => i.id === active.id) ?? null)}
      onDragCancel={() => setLifted(null)}
      onDragEnd={({ over }) => {
        setLifted(null);
        const to = lanes.find((l) => l.key === over?.id)?.key;
        if (!lifted || !to || !targets(lifted).includes(to)) return;
        setDropped(lifted.id);
        onMove(lifted, to);
      }}
    >
      <motion.div
        ref={board}
        className={styles.board}
        data-lifted={lifted !== null}
        style={{ "--lanes": lanes.length }}
        variants={rise}
      >
        {lanes.map((lane) => (
          <LaneView
            key={lane.key}
            lane={lane}
            count={items.filter((i) => laneOf(i) === lane.key).length}
            refuses={lifted !== null && laneOf(lifted) !== lane.key && !allowed?.includes(lane.key)}
            accepts={Boolean(allowed?.includes(lane.key))}
          >
            {(most) =>
              items
                .filter((i) => laneOf(i) === lane.key)
                .slice(0, most)
                .map((item) => (
                  <Card
                    key={item.id}
                    id={item.id}
                    movable={targets(item).length > 0}
                    // It is already where the hand let go of it. The others make room.
                    settled={dropped === item.id}
                    along={along}
                    onOpen={onOpen && (() => onOpen(item))}
                  >
                    {render(item)}
                  </Card>
                ))
            }
          </LaneView>
        ))}
      </motion.div>
      {mounted &&
        createPortal(
          <DragOverlay dropAnimation={null}>
            {lifted && <article className={clsx("task", styles.lifted)}>{render(lifted)}</article>}
          </DragOverlay>,
          document.body,
        )}
    </DndContext>
  );
}

type LaneProps<K extends string> = {
  lane: Lane<K>;
  count: number;
  refuses: boolean;
  accepts: boolean;
  children: (most: number) => ReactNode;
};
function LaneView<K extends string>({ lane, count, refuses, accepts, children }: LaneProps<K>) {
  const { setNodeRef, isOver } = useDroppable({ id: lane.key });
  const [most, setMost] = useState(AT_ONCE);
  return (
    <section
      ref={setNodeRef}
      className={clsx("lane well", styles.lane)}
      aria-label={lane.title}
      data-over={isOver && accepts}
      data-refuses={refuses}
    >
      <header>
        <h2>
          {lane.title}
          <small className="num">{count}</small>
        </h2>
        {lane.note && <small>{lane.note}</small>}
      </header>
      <AnimatePresence mode="popLayout" initial={false}>
        {children(most)}
      </AnimatePresence>
      {!count && <p className={styles.empty}>{lane.empty}</p>}
      {count > most && <Button onClick={() => setMost((m) => m + AT_ONCE)}>اعرض كمان</Button>}
    </section>
  );
}

type CardProps = {
  id: string;
  movable: boolean;
  settled: boolean;
  along: ReturnType<typeof useFocusAlong>;
  onOpen?: () => void;
  children: ReactNode;
  ref?: React.Ref<HTMLElement>;
};
function Card({ id, movable, settled, along: { focused, gone }, onOpen, children, ref }: CardProps) {
  useEffect(() => () => gone(id), [gone, id]);
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled: !movable });
  const open = (e: MouseEvent) => {
    if (!(e.target as Element).closest("button, a, [role=menuitem]")) onOpen?.();
  };
  return (
    <motion.article
      ref={(el) => {
        setNodeRef(el);
        // AnimatePresence measures the card through this one when it leaves a lane.
        if (typeof ref === "function") return ref(el);
        if (ref) ref.current = el;
      }}
      layout
      layoutId={`card-${id}`}
      transition={settled ? still : spring}
      initial={false}
      animate={{ opacity: isDragging ? 0.35 : 1 }}
      exit={{ opacity: 0 }}
      className={clsx("task", styles.card)}
      data-drag={movable}
      data-card={id}
      // Also from its menu, which is drawn elsewhere but belongs to it.
      onFocus={() => focused(id)}
      onClick={open}
      {...listeners}
    >
      {children}
    </motion.article>
  );
}
