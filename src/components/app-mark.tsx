import { APP_COLORS } from "@/lib/theme";

const MARK_PATH =
  "M90 59h12v1H90zM90 60h12v1H90zM90 61h12v1H90zM90 62h12v1H90zM90 63h12v1H90zM90 64h12v1H90z" +
  "M84 65h6v1H84zM84 66h6v1H84zM84 67h6v1H84zM84 68h6v1H84zM84 69h6v1H84zM84 70h6v1H84z" +
  "M84 71h10v1H84zM95 71h1v1H95zM84 72h12v1H84zM84 73h12v1H84zM84 74h12v1H84zM84 75h12v1H84z" +
  "M84 76h12v1H84zM84 77h12v1H84zM90 78h6v1H90zM90 79h6v1H90zM90 80h6v1H90zM90 81h6v1H90z" +
  "M90 82h6v1H90zM90 83h6v1H90zM78 84h31v1H78zM78 85h31v1H78zM78 86h31v1H78zM78 87h31v1H78z" +
  "M78 88h31v1H78zM78 89h31v1H78zM90 90h6v1H90zM90 91h6v1H90zM90 92h6v1H90zM90 93h6v1H90z" +
  "M90 94h6v1H90zM90 95h6v1H90zM78 96h6v1H78zM90 96h6v1H90zM78 97h6v1H78zM90 97h6v1H90z" +
  "M78 98h6v1H78zM90 98h6v1H90zM78 99h6v1H78zM90 99h6v1H90zM78 100h6v1H78zM90 100h6v1H90z" +
  "M78 101h6v1H78zM90 101h6v1H90zM72 102h6v1H72zM90 102h6v1H90zM71 103h7v1H71zM90 103h6v1H90z" +
  "M71 104h7v1H71zM90 104h6v1H90zM71 105h7v1H71zM90 105h6v1H90zM71 106h7v1H71zM90 106h6v1H90z" +
  "M71 107h7v1H71zM90 107h6v1H90zM72 108h6v1H72zM90 108h6v1H90zM78 109h12v1H78zM78 110h12v1H78z" +
  "M78 111h12v1H78zM78 112h12v1H78zM78 113h12v1H78zM78 114h12v1H78z";

/**
 * Inline brand mark matching public/icon.svg.
 *
 * Rendering this directly avoids importing next/image (23 KB client runtime)
 * across every route solely to display a 1.3 KB static SVG that next/image
 * cannot optimize anyway.
 */
export function AppMark({
  size,
  label,
  className,
}: {
  size: number;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 180 180"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={className}
    >
      <rect width="180" height="180" rx="40" fill={APP_COLORS.markBackground} />
      <path fill={APP_COLORS.markInk} d={MARK_PATH} />
    </svg>
  );
}
