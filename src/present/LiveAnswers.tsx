import { useState } from 'react';
import type { Deck } from '../model/types';
import { inputFields, live } from '../engine/live';
import { parseNumber } from '../engine/formula';
import { useLiveVersion } from '../render/live';

/**
 * Presenter view: every answer of the show in one place. Type here instead of on the slide if
 * that's easier; fix a typo; clear everything before a rehearsal ends and the real show starts.
 */
export function LiveAnswers({ deck, current }: { deck: Deck; current: number }) {
  useLiveVersion();
  const inputs = inputFields(deck);
  const vars = (deck.variables || []).filter((v) => inputs.has(v.id));
  const [confirm, setConfirm] = useState(false);
  if (!vars.length) return null;
  const kindOf = (id: string) => {
    const f = inputs.get(id)?.[0];
    const el = f ? findEl(deck, f.slide, f.elId) : null;
    return el?.input?.kind ?? 'text';
  };
  return (
    <div className="pv-answers">
      <div className="pv-notes-head">
        <span className="pv-label">Answers</span>
        {live.has() && (confirm
          ? <span><button className="pv-btn danger" onClick={() => { live.clear(); setConfirm(false); }}>Clear All</button><button className="pv-btn" onClick={() => setConfirm(false)}>Keep</button></span>
          : <button className="pv-btn" onClick={() => setConfirm(true)}>Clear…</button>)}
      </div>
      {vars.map((v) => {
        const where = inputs.get(v.id)!.map((f) => f.slide);
        const here = where.includes(current);
        const val = live.get(v.id) ?? '';
        const kind = kindOf(v.id);
        const bad = kind === 'number' && !!val.trim() && parseNumber(val) === null;
        return (
          <label key={v.id} className={'pv-answer' + (here ? ' here' : '') + (bad ? ' bad' : '')}>
            <span className="pv-answer-name">{v.name}<small>slide {where.map((i) => i + 1).join(', ')}</small></span>
            <input value={val} placeholder={kind === 'number' ? 'number' : 'text'} inputMode={kind === 'number' ? 'decimal' : 'text'} spellCheck={false}
              onChange={(e) => live.set(v.id, e.target.value)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur(); }} />
          </label>
        );
      })}
    </div>
  );
}

function findEl(deck: Deck, slide: number, id: string) {
  const walk = (els: Deck['slides'][number]['elements']): Deck['slides'][number]['elements'][number] | null => {
    for (const e of els) { if (e.id === id) return e; if (e.type === 'group') { const f = walk(e.children); if (f) return f; } }
    return null;
  };
  return walk(deck.slides[slide]?.elements || []);
}
