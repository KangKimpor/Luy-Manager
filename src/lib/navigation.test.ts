import { describe, expect, it } from "vitest";
import {
  classifyNavigation,
  isFormRoute,
  isModalRoute,
  isNavActive,
  isRootTabRoute,
  MAIN_NAV,
  SIDEBAR_NAV,
} from "./navigation";

describe("navigation", () => {
  it("puts Home, Activity, Accounts, Budgets and Insights in the mobile tab dock", () => {
    expect(MAIN_NAV.map((item) => item.label)).toEqual(["Home", "Activity", "Accounts", "Budgets", "Insights"]);
    expect(SIDEBAR_NAV.map((item) => item.label)).toEqual([
      "Home",
      "Activity",
      "Accounts",
      "Budgets",
      "Insights",
      "Settings",
    ]);
  });

  it("matches route boundaries and keeps Home exclusive", () => {
    expect(isNavActive("/reports/overall", "/reports")).toBe(true);
    expect(isNavActive("/budgets/new", "/budgets")).toBe(true);
    expect(isNavActive("/accounts/new", "/accounts")).toBe(true);
    expect(isNavActive("/accounts-other", "/accounts")).toBe(false);
    expect(isNavActive("/reports", "/")).toBe(false);
    expect(isNavActive("/", "/")).toBe(true);
  });

  it("identifies form routes for compact chrome", () => {
    expect(isFormRoute("/add")).toBe(true);
    expect(isFormRoute("/add/screenshot")).toBe(true);
    expect(isFormRoute("/transactions/tx-1/edit")).toBe(true);
    expect(isFormRoute("/accounts/new")).toBe(true);
    expect(isFormRoute("/accounts/acc-1/edit")).toBe(true);
    expect(isFormRoute("/budgets/new")).toBe(true);

    expect(isFormRoute("/")).toBe(false);
    expect(isFormRoute("/transactions")).toBe(false);
    expect(isFormRoute("/accounts")).toBe(false);
    expect(isFormRoute("/budgets")).toBe(false);
    expect(isFormRoute("/reports")).toBe(false);
    expect(isFormRoute("/reports/overall")).toBe(false);
    expect(isFormRoute("/settings")).toBe(false);
    expect(isFormRoute("/login")).toBe(false);
  });

  it("identifies root tab routes and modal routes ignoring query and hash", () => {
    expect(isRootTabRoute("/")).toBe(true);
    expect(isRootTabRoute("/transactions")).toBe(true);
    expect(isRootTabRoute("/accounts?view=all")).toBe(true);
    expect(isRootTabRoute("/budgets#summary")).toBe(true);
    expect(isRootTabRoute("/reports/")).toBe(true);

    expect(isRootTabRoute("/reports/overall")).toBe(false);
    expect(isRootTabRoute("/settings")).toBe(false);
    expect(isRootTabRoute("/add")).toBe(false);
    expect(isRootTabRoute("/accounts/new")).toBe(false);

    expect(isModalRoute("/add")).toBe(true);
    expect(isModalRoute("/add?type=expense")).toBe(true);
    expect(isModalRoute("/add/screenshot#crop")).toBe(true);
    expect(isModalRoute("/")).toBe(false);
    expect(isModalRoute("/settings")).toBe(false);
    expect(isModalRoute("/add/other")).toBe(false);
  });

  it("classifies navigation transitions for tabs, modals, and drill-downs", () => {
    // Tab switches crossfade
    expect(classifyNavigation("/", "/transactions")).toBe("nav");
    expect(classifyNavigation("/transactions?month=2026-10", "/reports#top")).toBe("nav");
    expect(classifyNavigation("/accounts", "/budgets")).toBe("nav");

    // Entering and leaving modal routes
    expect(classifyNavigation("/", "/add")).toBe("nav-modal");
    expect(classifyNavigation("/transactions?month=2026-10", "/add#amount")).toBe("nav-modal");
    expect(classifyNavigation("/settings", "/add/screenshot")).toBe("nav-modal");
    expect(classifyNavigation("/add", "/")).toBe("nav-dismiss");
    expect(classifyNavigation("/add/screenshot", "/transactions")).toBe("nav-dismiss");
    expect(classifyNavigation("/add", "/settings")).toBe("nav-dismiss");

    // Moving inside the modal flow
    expect(classifyNavigation("/add", "/add/screenshot")).toBe("nav-push");
    expect(classifyNavigation("/add/screenshot", "/add")).toBe("nav-pop");

    // Root tab <-> sub-route drill-downs
    expect(classifyNavigation("/", "/settings")).toBe("nav-push");
    expect(classifyNavigation("/settings", "/")).toBe("nav-pop");
    expect(classifyNavigation("/accounts", "/accounts/new")).toBe("nav-push");
    expect(classifyNavigation("/accounts/new", "/accounts")).toBe("nav-pop");
    expect(classifyNavigation("/accounts", "/accounts/acc-1/edit")).toBe("nav-push");
    expect(classifyNavigation("/transactions", "/transactions/tx-1/edit")).toBe("nav-push");
    expect(classifyNavigation("/budgets", "/budgets/new")).toBe("nav-push");
    expect(classifyNavigation("/reports", "/reports/overall")).toBe("nav-push");
    expect(classifyNavigation("/reports/overall", "/reports")).toBe("nav-pop");
    expect(classifyNavigation("/", "/more")).toBe("nav-push");

    // Sub-route <-> sub-route by segment depth
    expect(classifyNavigation("/settings", "/settings/profile")).toBe("nav-push");
    expect(classifyNavigation("/settings/profile", "/settings")).toBe("nav-pop");
    expect(classifyNavigation("/accounts/new", "/accounts/acc-1/edit")).toBe("nav-push");
    expect(classifyNavigation("/transactions/tx-1/edit", "/reports/overall")).toBe("nav-pop");
    expect(classifyNavigation("/more", "/settings")).toBe("nav");
  });
});
