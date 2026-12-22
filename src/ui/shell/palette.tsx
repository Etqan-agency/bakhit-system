"use client";
import { Search, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { search } from "@/features/customers/actions";
import { normalizeArabic } from "@/lib/arabic";
import { STAGE } from "@/lib/labels";
import type { NavPage } from "@/lib/nav";
import { displayPhone } from "@/lib/phone";
import { Dialog } from "../overlays";
import { Pit } from "../primitives";

export function usePalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // e.code, so it also works while the keyboard is set to Arabic
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

type Props = ReturnType<typeof usePalette> & { pages: (NavPage & { section: string })[] };

export function Palette({ open, setOpen, pages }: Props) {
  return (
    <Dialog bare open={open} onOpenChange={setOpen} title="بحث" width={560} className="palette">
      <Hits pages={pages} close={() => setOpen(false)} />
    </Dialog>
  );
}

function Hits({ pages, close }: { pages: Props["pages"]; close: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<Awaited<ReturnType<typeof search>> | null>(null);
  const latest = useRef("");
  const needle = normalizeArabic(query);
  useEffect(() => {
    latest.current = needle;
    if (needle.length < 2) return setFound(null);
    const wait = setTimeout(async () => {
      const result = await search(needle).catch(() => null);
      if (latest.current === needle) setFound(result);
    }, 160);
    return () => clearTimeout(wait);
  }, [needle]);
  const hits = [
    ...(found?.ok ? found.data : []).map((c) => ({
      href: `/customers/${c.id}`,
      icon: UserRound,
      label: c.name,
      section: [STAGE[c.stage], c.phone && displayPhone(c.phone)].filter(Boolean).join(" · "),
    })),
    ...pages.filter((p) => normalizeArabic(`${p.label} ${p.section}`).includes(needle)).slice(0, 8),
  ];
  const open = (href?: string) => {
    if (!href) return;
    close();
    router.push(href);
  };
  return (
    <div className="body">
      <label className="input">
        <Search size={18} />
        <input
          type="search"
          role="combobox"
          aria-expanded
          aria-controls="palette-hits"
          aria-activedescendant={hits[at] ? `hit-${at}` : undefined}
          value={query}
          placeholder="اسم عميل، رقم موبايل، أو صفحة"
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (move && hits.length) {
              e.preventDefault();
              setAt((i) => (i + move + hits.length) % hits.length);
            }
            if (e.key === "Enter") open(hits[at]?.href);
          }}
        />
      </label>
      <div role="listbox" id="palette-hits" aria-label="النتائج">
        {hits.map((p, i) => (
          <button
            key={p.href}
            id={`hit-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            className="hit"
            aria-selected={i === at}
            onPointerMove={() => setAt(i)}
            onClick={() => open(p.href)}
          >
            <Pit icon={p.icon} />
            <strong className="duo">{p.label}</strong>
            <small>{p.section}</small>
          </button>
        ))}
      </div>
      {!hits.length && <p className="empty">مفيش نتائج.</p>}
    </div>
  );
}
