import { useMemo } from 'react';
import type { ThemeColorKey } from '../model/types';
import { useEditor, update } from '../store/editor';
import { Section, Row, PopUp, Segmented, Switch } from '../ui/controls';
import { ColorWell } from '../ui/ColorPicker';
import { THEMES, fontLabel } from '../model/themes';
import { fontMenuOptions } from './fontOptions';
import { SlideThumb } from '../render/SlideView';
import { makeSlide } from '../model/defaults';
import * as C from '../editor/commands';
import { resolveFont } from '../model/util';
import { LiveValuesSection } from './LivePanel';

const COLOR_KEYS: { k: ThemeColorKey; l: string }[] = [
  { k: 'bg', l: 'Background' }, { k: 'bg2', l: 'Background 2' }, { k: 'text', l: 'Text' }, { k: 'text2', l: 'Text 2' },
  { k: 'accent1', l: 'Accent 1' }, { k: 'accent2', l: 'Accent 2' }, { k: 'accent3', l: 'Accent 3' }, { k: 'accent4', l: 'Accent 4' }, { k: 'accent5', l: 'Accent 5' }, { k: 'accent6', l: 'Accent 6' },
];

export function DocumentPanel() {
  const deck = useEditor((s) => s.deck)!;
  const theme = deck.theme;
  const previews = useMemo(() => THEMES.map((t) => ({ t, s: makeSlide('title', deck.width, deck.height, t) })), [deck.width, deck.height]);
  return (
    <>
      <Section title="Presentation" collapsible={false}>
        <Row label="Title">
          <input className="field" style={{ flex: 1 }} value={deck.title} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => update((d) => { d.title = e.target.value; }, { key: 'title' })} />
        </Row>
        <Row label="Slide Size">
          <Segmented<string> value={deck.width / deck.height > 1.5 ? '16:9' : '4:3'} options={[{ value: '16:9', label: '16:9 Wide' }, { value: '4:3', label: '4:3' }]} onChange={(v) => C.setSlideSize(v as '16:9')} />
        </Row>
      </Section>
      <LiveValuesSection />
      <Section title="Theme">
        <div className="theme-grid">
          {previews.map(({ t, s }) => (
            <button key={t.id} className={'theme-tile' + (theme.id === t.id ? ' on' : '')} onClick={() => C.setTheme(t.id)}>
              <SlideThumb slide={s} theme={t} width={deck.width} height={deck.height} boxWidth={104} />
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Theme Colors" defaultOpen={false}>
        <div className="theme-colors">
          {COLOR_KEYS.map(({ k, l }) => (
            <label key={k} className="tc-item" title={l}>
              <ColorWell size="small" value={theme.colors[k]} theme={theme} allowAlpha={false}
                onChange={(c) => update((d) => { d.theme.colors[k] = c.startsWith('@') ? d.theme.colors[c.slice(1) as ThemeColorKey] : c; d.theme.id = 'custom'; }, { key: 'tc' + k })} />
              <span>{l}</span>
            </label>
          ))}
        </div>
      </Section>
      <Section title="Theme Fonts" defaultOpen={false}>
        {(['heading', 'body'] as const).map((k) => (
          <Row key={k} label={k === 'heading' ? 'Headings' : 'Body'}>
            <PopUp<string> value={theme.fonts[k]} options={fontMenuOptions()}
              renderLabel={(v) => <span style={{ fontFamily: resolveFont(v || '', theme) }}>{fontLabel(v || '')}</span>}
              onChange={(f) => update((d) => { d.theme.fonts[k] = f; })} />
          </Row>
        ))}
      </Section>
      <Section title="Slideshow">
        <Row label="Loop"><Switch checked={deck.settings.loop} onChange={(v) => C.setDeckSetting('loop', v)} /><span className="label-2 small">Restart after the last slide</span></Row>
        <Row label="Numbers"><Switch checked={deck.settings.showSlideNumbers} onChange={(v) => C.setDeckSetting('showSlideNumbers', v)} /><span className="label-2 small">Show slide numbers</span></Row>
        <Row label="Download"><Switch checked={deck.settings.allowDownload} onChange={(v) => C.setDeckSetting('allowDownload', v)} /><span className="label-2 small">Viewers of a shared link can download</span></Row>
      </Section>
    </>
  );
}
