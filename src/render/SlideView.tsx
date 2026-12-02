import { memo, useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Slide, Theme, SlideElement, Fill } from '../model/types';
import { ElementView, HiddenCtx, SlideCtx, StillCtx, type RenderMode } from './ElementView';
import { fillCss } from './fill';
import { useAssetsVersion } from './useAsset';
import { resolveColor } from '../model/util';

export function themeVars(theme: Theme): CSSProperties {
  const v: Record<string, string> = {};
  for (const [k, c] of Object.entries(theme.colors)) v[`--c-${k}`] = c;
  return v as CSSProperties;
}

export function slideBackground(slide: Pick<Slide, 'background'>, theme: Theme): Fill {
  return slide.background ?? theme.background;
}

export const SlideBackground = memo(function SlideBackground({ fill, theme }: { fill: Fill; theme: Theme }) {
  useAssetsVersion();
  const base = resolveColor(theme.colors.bg, theme);
  return <div className="slide-bg" style={{ position: 'absolute', inset: 0, backgroundColor: base, ...fillCss(fill, theme) }} />;
});

interface Props {
  slide: Slide;
  theme: Theme;
  width: number;
  height: number;
  mode: RenderMode;
  /** Elements to keep invisible (pending entrance builds / being edited). */
  hiddenIds?: Set<string> | null;
  /** Replace rendering of specific elements. */
  renderOverride?: (el: SlideElement) => ReactNode | undefined;
  style?: CSSProperties;
  className?: string;
  children?: ReactNode;
  slideNumber?: number;
}

export const SlideView = memo(function SlideView({ slide, theme, width, height, mode, hiddenIds, renderOverride, style, className, children, slideNumber }: Props) {
  const glassCtx = useMemo(() => ({ slide, width, height, mode }), [slide, width, height, mode]);
  return (
    <div className={'slide ' + (className || '')} style={{ position: 'absolute', left: 0, top: 0, width, height, ...themeVars(theme), ...style }}>
      <SlideBackground fill={slideBackground(slide, theme)} theme={theme} />
      <SlideCtx.Provider value={glassCtx}>
      <HiddenCtx.Provider value={hiddenIds ?? null}>
        {slide.elements.map((el) => {
          const o = renderOverride?.(el);
          if (o !== undefined) return o;
          return <ElementView key={el.id} el={el} theme={theme} mode={mode} hidden={hiddenIds?.has(el.id)} />;
        })}
      </HiddenCtx.Provider>
      </SlideCtx.Provider>
      {slideNumber != null && (
        <div style={{ position: 'absolute', right: 48, bottom: 32, fontSize: 24, color: resolveColor('@text2', theme), fontFamily: 'Inter Variable, system-ui', fontVariantNumeric: 'tabular-nums' }}>{slideNumber}</div>
      )}
      {children}
    </div>
  );
});

/** A slide scaled into a box of the given pixel width. */
export const SlideThumb = memo(function SlideThumb({ slide, theme, width, height, boxWidth }: { slide: Slide; theme: Theme; width: number; height: number; boxWidth: number }) {
  const s = boxWidth / width;
  return (
    <div className="thumb-wrap" style={{ position: 'relative', width: boxWidth, height: height * s, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width, height, transform: `scale(${s})`, transformOrigin: '0 0' }}>
        <StillCtx.Provider value>
          <SlideView slide={slide} theme={theme} width={width} height={height} mode="thumb" />
        </StillCtx.Provider>
      </div>
    </div>
  );
});
