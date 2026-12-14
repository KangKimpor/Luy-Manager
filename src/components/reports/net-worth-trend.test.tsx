import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DeferredNetWorthTrend } from "./deferred-net-worth-trend";
import { NetWorthTrend } from "./net-worth-trend";

it("renders empty copy when there is no history", () => {
  render(<NetWorthTrend points={[]} currency="USD" />);
  expect(screen.getByText("Not enough history yet.")).toBeInTheDocument();
});

it("renders SVG trend line, area gradient, and short month labels immediately", () => {
  const { container } = render(
    <DeferredNetWorthTrend
      currency="USD"
      points={[
        { label: "January 2026", minor: 100_000 },
        { label: "February 2026", minor: 125_000 },
        { label: "March 2026", minor: 150_000 },
      ]}
    />,
  );
  expect(screen.getByRole("img")).toHaveAccessibleName("Estimated net worth over twelve months in USD");
  expect(container.querySelectorAll("svg path").length).toBe(2);
  expect(screen.getByText("Jan")).toBeInTheDocument();
  expect(screen.getByText("Feb")).toBeInTheDocument();
  expect(screen.getByText("Mar")).toBeInTheDocument();
});

it("shows formatted net worth on pointer scrub and clears on leave", () => {
  const { container } = render(
    <NetWorthTrend
      currency="KHR"
      points={[
        { label: "January 2026", minor: 400_000_00 },
        { label: "February 2026", minor: 500_000_00 },
      ]}
    />,
  );
  const plot = container.querySelector("svg")?.parentElement;
  expect(plot).not.toBeNull();
  if (!plot) return;
  plot.getBoundingClientRect = () => ({
    left: 0, top: 0, right: 200, bottom: 160, width: 200, height: 160, x: 0, y: 0, toJSON: () => ({}),
  });
  fireEvent.pointerMove(plot, { clientX: 190 });
  expect(screen.getByText("February 2026")).toBeInTheDocument();
  expect(screen.getByText(/Net worth:/)).toBeInTheDocument();
  fireEvent.pointerLeave(plot);
  expect(screen.queryByText("February 2026")).not.toBeInTheDocument();
});
