import type { ComponentType, SVGProps } from "react";

export interface AppIconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  size?: number | string;
}
export type AppIconType = ComponentType<AppIconProps>;

export function InlineSvg({
  iconName,
  markup,
  size = 24,
  rotation = 0,
  style,
  ...props
}: AppIconProps & { iconName: string; markup: string; rotation?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      data-icon={iconName}
      aria-hidden={props["aria-label"] ? undefined : true}
      role={props["aria-label"] ? "img" : undefined}
      {...props}
      style={{
        display: "inline-block",
        flexShrink: 0,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        ...style,
      }}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

export function icon(name: string, markup: string, rotation = 0): AppIconType {
  return function Icon(props) {
    return <InlineSvg iconName={name} markup={markup} rotation={rotation} {...props} />;
  };
}
