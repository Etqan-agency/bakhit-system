import {
  AlarmClock,
  BadgeCheck,
  CalendarOff,
  ChartColumn,
  ClipboardList,
  Headset,
  House,
  KeyRound,
  LayoutGrid,
  type LucideIcon,
  Mail,
  MessagesSquare,
  PackageCheck,
  Palette,
  Route,
  Settings2,
  ShoppingBag,
  Timer,
  TriangleAlert,
  UserRound,
  UsersRound,
  Wallet,
  WalletCards,
  Wrench,
} from "lucide-react";
import { type Actor, can } from "./policy";

export type NavPage = {
  href: string;
  label: string;
  icon: LucideIcon;
  show?: (a: Actor) => boolean;
};
export type NavSection = { id: string; label: string; icon: LucideIcon; pages: NavPage[] };

const leads = (a: Actor) => can(a, "team.read");
const does =
  (...fns: Actor["functions"]) =>
  (a: Actor) =>
    leads(a) || fns.some((f) => a.functions.includes(f) || a.coverFunctions?.includes(f));
const gm = (a: Actor) => can(a, "settings.manage");

/** The rail and its pages. Hiding here is a courtesy; every page still checks permissions on the server. */
export const NAV: NavSection[] = [
  {
    id: "board",
    label: "لوحتي",
    icon: House,
    pages: [
      { href: "/board", label: "نظرة عامة", icon: LayoutGrid },
      {
        href: "/board/company",
        label: "أرقام الشركة",
        icon: ChartColumn,
        show: (a) => can(a, "company.read"),
      },
      { href: "/board/team", label: "فريقي النهارده", icon: UsersRound, show: leads },
      { href: "/board/late", label: "عدّى وقته", icon: AlarmClock, show: leads },
      { href: "/board/time", label: "وقتي", icon: Timer },
    ],
  },
  {
    id: "customers",
    label: "العملاء",
    icon: UserRound,
    pages: [{ href: "/customers", label: "كل العملاء", icon: UserRound }],
  },
  {
    id: "pipeline",
    label: "المسار",
    icon: Route,
    pages: [
      { href: "/pipeline/sales", label: "المبيعات", icon: ShoppingBag, show: does("sales") },
      {
        href: "/pipeline/onboarding",
        label: "الاستلام والتجهيز",
        icon: PackageCheck,
        show: does("onboarding", "account_mgmt"),
      },
      { href: "/pipeline/operations", label: "التشغيل", icon: Wrench, show: does("operations") },
      {
        href: "/pipeline/issues",
        label: "المشكلات التقنية",
        icon: TriangleAlert,
        show: does("technical", "operations"),
      },
      { href: "/pipeline/accounts", label: "إدارة الحسابات", icon: Headset, show: does("account_mgmt") },
    ],
  },
  {
    id: "collections",
    label: "التحصيل",
    icon: Wallet,
    pages: [
      {
        href: "/collections",
        label: "المستحق",
        icon: Wallet,
        show: does("sales", "account_mgmt", "collections"),
      },
      {
        href: "/collections/received",
        label: "آخر التحصيلات",
        icon: WalletCards,
        show: does("sales", "account_mgmt", "collections"),
      },
    ],
  },
  {
    id: "chat",
    label: "المحادثات",
    icon: MessagesSquare,
    pages: [{ href: "/chat", label: "المحادثات", icon: MessagesSquare }],
  },
  {
    id: "team",
    label: "الفريق",
    icon: Settings2,
    pages: [
      { href: "/team/members", label: "الموظفين", icon: BadgeCheck, show: leads },
      { href: "/team", label: "شغل الفريق", icon: ClipboardList, show: leads },
      { href: "/team/time", label: "وقت الفريق", icon: Timer, show: (a) => can(a, "time.team") },
      { href: "/team/invitations", label: "الدعوات", icon: Mail, show: leads },
      { href: "/team/leaves", label: "الإجازات", icon: CalendarOff, show: leads },
      { href: "/team/permissions", label: "الصلاحيات", icon: KeyRound, show: gm },
      { href: "/team/settings", label: "إعدادات السيستم", icon: Settings2, show: gm },
      { href: "/design", label: "نظام التصميم", icon: Palette, show: gm },
    ],
  },
];

export const visibleNav = (actor: Actor): NavSection[] =>
  NAV.map((s) => ({ ...s, pages: s.pages.filter((p) => p.show?.(actor) ?? true) })).filter((s) => s.pages.length > 0);
