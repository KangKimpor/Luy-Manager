import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const { link } = vi.hoisted(() => ({ link: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({
    children,
    prefetch,
    transitionTypes: _transitionTypes,
    ...props
  }: React.ComponentProps<"a"> & { prefetch?: boolean | null; transitionTypes?: string[] }) => {
    void _transitionTypes;
    link(prefetch);
    return <a {...props}>{children}</a>;
  },
  useLinkStatus: () => ({ pending: false }),
}));
import { AppLink } from "./app-link";

afterEach(() => { cleanup(); link.mockClear(); });

test("uses Next's shell prefetch default and preserves explicit opt-outs", () => {
  render(<AppLink href="/reports">Reports</AppLink>);
  expect(link).toHaveBeenLastCalledWith(undefined);
  render(<AppLink href="/transactions" prefetch={false}>Activity</AppLink>);
  expect(link).toHaveBeenLastCalledWith(false);
});

test("promotes prefetch to full on pointer intent without overriding explicit opt-outs", () => {
  render(
    <>
      <AppLink href="/reports">Reports</AppLink>
      <AppLink href="/transactions" prefetch={false}>Activity</AppLink>
    </>,
  );

  link.mockClear();
  fireEvent.pointerDown(screen.getByRole("link", { name: "Reports" }));
  expect(link).toHaveBeenLastCalledWith(true);

  link.mockClear();
  fireEvent.pointerDown(screen.getByRole("link", { name: "Activity" }));
  expect(link).not.toHaveBeenCalledWith(true);
});
