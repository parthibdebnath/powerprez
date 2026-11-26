import { Sheet } from '../ui/Dialog';
import { formatShortcut } from '../ui/Menu';

const GROUPS: { title: string; items: [string, string][] }[] = [
  { title: 'Editing', items: [['Mod+Z', 'Undo'], ['Mod+Shift+Z', 'Redo'], ['Mod+D', 'Duplicate'], ['Mod+G', 'Group'], ['Mod+Shift+G', 'Ungroup'], ['Mod+L', 'Lock'], ['Mod+Alt+C', 'Copy style'], ['Mod+Alt+V', 'Paste style'], ['Enter', 'Edit text / crop image'], ['Escape', 'Stop editing / deselect'], ['Tab', 'Select next object']] },
  { title: 'Moving', items: [['ArrowRight', 'Nudge 1 pt'], ['Shift+ArrowRight', 'Nudge 10 pt'], ['Shift', 'Drag: constrain · Resize: keep proportions'], ['Alt', 'Drag: duplicate · Resize: from center'], ['Mod', 'Hold while dragging to disable snapping']] },
  { title: 'Slides', items: [['Mod+Shift+N', 'New slide'], ['Mod+Shift+D', 'Duplicate slide (for Morph)'], ['PageDown', 'Next slide'], ['PageUp', 'Previous slide']] },
  { title: 'Slideshow', items: [['Mod+Enter', 'Play from current slide'], ['Mod+Shift+Enter', 'Play from beginning'], ['Mod+Alt+Enter', 'Play with presenter view'], ['Space', 'Next build / slide'], ['B', 'Black screen'], ['W', 'White screen'], ['G', 'Slide grid'], ['L', 'Laser pointer'], ['F', 'Full screen'], ['Escape', 'End show']] },
];

export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} width={660}>
      <div className="sheet-head">Keyboard Shortcuts & Morph</div>
      <div className="sheet-body shortcuts">
        <div className="morph-help">
          <b>How Morph works.</b> Duplicate a slide (⌘⇧D / Ctrl+Shift+D), then move, resize, rotate or recolor objects on the copy and set its transition to <b>Morph</b>. Objects that exist on both slides glide into place; new ones fade in, removed ones fade out. Use <b>Words</b> or <b>Characters</b> mode to make text rearrange itself. To force two different objects to match, give both the same name beginning with <b>!!</b> (Arrange → Name).
        </div>
        <div className="sc-grid">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="caps">{g.title}</div>
              {g.items.map(([k, l]) => (
                <div key={k + l} className="sc-row"><span>{l}</span><span className="kbd">{k.includes('+') || k.length > 1 ? formatShortcut(k) : k}</span></div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="sheet-foot"><button className="btn large primary" onClick={onClose}>Done</button></div>
    </Sheet>
  );
}
