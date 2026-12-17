import * as React from 'react';

export interface LiquidGlassProps extends React.HTMLAttributes<HTMLElement> {
  /** Element to render. Default: 'div'. */
  as?: React.ElementType;
  /** Corner radius in px, or 'full' for a pill shape. Default: 24. */
  radius?: number | 'full';
  /** Background frost opacity (0–1). Default: 0.08. */
  frost?: number;
  /** Backdrop saturation. Default: 1.4. */
  saturation?: number;
  /** Backdrop brightness. Default: 1.05. */
  brightness?: number;
  /** Displacement scale (negative = refract inward). Default: -110. */
  scale?: number;
  /** Output blur softening the refraction. Default: 0.4. */
  displace?: number;
  /** Refractive edge thickness ratio. Default: 0.07. */
  border?: number;
  /** Per-channel displacement offsets (chromatic aberration). */
  chromatic?: { r: number; g: number; b: number };
  /** Specular sheen follows the cursor. Hover-capable (desktop) pointers only. Default: false. */
  tracking?: boolean;
  /** Liquid wobble toward the cursor with springy return. `true` = 0.14, or pass 0–1 strength. Skipped under prefers-reduced-motion. Default: false. */
  elastic?: boolean | number;
  children?: React.ReactNode;
}

export const LiquidGlass: React.ForwardRefExoticComponent<
  LiquidGlassProps & React.RefAttributes<HTMLElement>
>;

export interface LiquidToggleProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}

/** Liquid glass switch (jh3y bNVWoBW port, iOS proportions). */
export function LiquidToggle(props: LiquidToggleProps): React.JSX.Element;

export interface GlassTabBarItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  /** Makes the item a link. */
  href?: string;
}

export interface GlassTabBarProps extends Omit<React.HTMLAttributes<HTMLElement>, 'onChange'> {
  items: GlassTabBarItem[];
  /** The current item's id. */
  value?: string;
  onChange?: (id: string, event: React.MouseEvent) => void;
  /** Stands on end: icons only, names while held (iPhone Duo, landscape). Default: false. */
  vertical?: boolean;
}

/** Floating tab bar like iOS 26's: tap, or hold and drag the glass lens. The app positions it. */
export function GlassTabBar(props: GlassTabBarProps): React.JSX.Element;

/**
 * The lens alone, for your own markup. Give the host position: relative; null without a host. Put the items in one child
 * with data-glass-items and the lens shows them lit and magnified.
 */
export function attachGlassLens(
  host: HTMLElement | null,
  options?: { itemSelector?: string; activeSelector?: string; swellW?: number; swellH?: number; grows?: boolean }
): { sync(instant?: boolean): void; destroy(): void } | null;
