import { ChartNoAxesColumn, ExpenseList, House, PieChart, Settings, Wallet } from "@/components/app-icon-shell";

export const MAIN_NAV = [
  { href: "/", label: "Home", icon: House },
  { href: "/transactions", label: "Activity", icon: ExpenseList },
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/budgets", label: "Budgets", icon: PieChart },
  { href: "/reports", label: "Insights", icon: ChartNoAxesColumn },
] as const;

export const SIDEBAR_NAV = [
  { href: "/", label: "Home", icon: House },
  { href: "/transactions", label: "Activity", icon: ExpenseList },
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/budgets", label: "Budgets", icon: PieChart },
  { href: "/reports", label: "Insights", icon: ChartNoAxesColumn },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

const FORM_ROUTE_PATTERNS: readonly RegExp[] = [
  /^\/add$/,
  /^\/add\/screenshot$/,
  /^\/add\/statement$/,
  /^\/transactions\/[^/]+\/edit$/,
  /^\/accounts\/new$/,
  /^\/accounts\/[^/]+\/edit$/,
  /^\/budgets\/new$/,
];

export function isFormRoute(pathname: string): boolean {
  return FORM_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

export type NavTransitionType = "nav" | "nav-push" | "nav-pop" | "nav-modal" | "nav-dismiss";

const ROOT_TAB_ROUTES = new Set<string>(MAIN_NAV.map((item) => item.href));

function normalizePathname(pathname: string): string {
  const clean = pathname.split(/[?#]/, 1)[0] || "/";
  return clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

export function isRootTabRoute(pathname: string): boolean {
  return ROOT_TAB_ROUTES.has(normalizePathname(pathname));
}

export function isModalRoute(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return clean === "/add" || clean === "/add/screenshot" || clean === "/add/statement";
}

export function classifyNavigation(fromPathname: string, toPathname: string): NavTransitionType {
  const from = normalizePathname(fromPathname);
  const to = normalizePathname(toPathname);
  const fromModal = isModalRoute(from);
  const toModal = isModalRoute(to);

  if (!fromModal && toModal) return "nav-modal";
  if (from === "/add" && (to === "/add/screenshot" || to === "/add/statement")) return "nav-push";
  if ((from === "/add/screenshot" || from === "/add/statement") && to === "/add") return "nav-pop";
  if (fromModal && !toModal) return "nav-dismiss";

  const fromRoot = isRootTabRoute(from);
  const toRoot = isRootTabRoute(to);

  if (fromRoot && toRoot) return "nav";
  if (fromRoot && !toRoot) return "nav-push";
  if (!fromRoot && toRoot) return "nav-pop";

  const fromDepth = from.split("/").filter(Boolean).length;
  const toDepth = to.split("/").filter(Boolean).length;
  if (toDepth > fromDepth) return "nav-push";
  if (toDepth < fromDepth) return "nav-pop";
  return "nav";
}
