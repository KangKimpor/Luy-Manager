import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { money } from "@/lib/money";
import { CHART_COLORS } from "@/lib/theme";
import { CategoryDonut } from "./category-donut";
import { DeferredCategoryDonut } from "./deferred-category-donut";

it("labels readable slices and describes even the smallest slice accessibly", () => {
  render(<CategoryDonut total={money(10000, "USD")} label="Total spent" slices={[
    { name: "Food", share: 0.65, color: CHART_COLORS.categories[0], total: money(6500, "USD"), transactionCount: 10 },
    { name: "Home", share: 0.32, color: CHART_COLORS.categories[1], total: money(3200, "USD"), transactionCount: 2 },
    { name: "Other", share: 0.03, color: CHART_COLORS.categories[2], total: money(300, "USD"), transactionCount: 1 },
  ]} />);
  expect(screen.getByText("65%")).toBeInTheDocument();
  expect(screen.getByText("32%")).toBeInTheDocument();
  expect(screen.queryByText("3%")).not.toBeInTheDocument();
  expect(screen.getByRole("img")).toHaveAccessibleName(/Other: \$3.00, 3.0%, 1 transactions/);
});

it("renders a single category as the full total", () => {
  render(<CategoryDonut total={money(500, "USD")} label="Total received" slices={[
    { name: "Salary", share: 1, color: CHART_COLORS.categories[0], total: money(500, "USD"), transactionCount: 1 },
  ]} />);
  expect(screen.getByText("100%")).toBeInTheDocument();
  expect(screen.getByText("$5.00")).toBeInTheDocument();
});

it("shows and dismisses slice details on pointer interaction", () => {
  const { container } = render(
    <DeferredCategoryDonut
      total={money(10000, "USD")}
      label="Total spent"
      slices={[
        { name: "Food", share: 0.65, color: CHART_COLORS.categories[0], total: money(6500, "USD"), transactionCount: 10 },
        { name: "Home", share: 0.35, color: CHART_COLORS.categories[1], total: money(3500, "USD"), transactionCount: 1 },
      ]}
    />,
  );
  const paths = container.querySelectorAll("svg path");
  expect(paths.length).toBe(2);
  fireEvent.pointerEnter(paths[1]);
  expect(screen.getByText("Home")).toBeInTheDocument();
  expect(screen.getByText(/\$35\.00 \(35\.0%\) · 1 transaction$/)).toBeInTheDocument();
  fireEvent.pointerLeave(screen.getByRole("img"));
  expect(screen.queryByText("Home")).not.toBeInTheDocument();
});
