import type { MenuItem } from '../ui/Menu';
import { useEditor, undo, redo, selectedElements, currentSlide, select, enterGroup, exitGroup } from '../store/editor';
import { useUI, setAppearance, setGrid } from '../store/ui';
import * as C from './commands';
import * as A from './actions';
import { SHAPES, SHAPE_GROUPS } from '../model/shapes';
import { LAYOUTS } from '../model/defaults';
import { TRANSITIONS } from '../engine/transitions';
import type { ShapeKind, ChartType } from '../model/types';
import { execFormat, getActiveEditor, insertLinkAtSelection } from './TextEditor';
import { promptDialog } from '../ui/Dialog';
import { openCloud } from '../ui/Cloud';
import type { Pt } from '../model/util';

const S = () => useEditor.getState();
const hasSel = () => S().selection.length > 0;
const single = () => selectedElements()[0];

export const shapeSubmenu = (): MenuItem[] => SHAPE_GROUPS.flatMap((g, gi) => [
  ...(gi ? ['sep' as const] : []),
  { header: g },
  ...(Object.entries(SHAPES) as [ShapeKind, (typeof SHAPES)[ShapeKind]][]).filter(([, v]) => v.group === g).map(([k, v]) => ({ label: v.label, action: () => C.insertShape(k) })),
]);

export const lineSubmenu = (): MenuItem[] => [
  { label: 'Line', action: () => C.insertLine('line') },
  { label: 'Arrow', action: () => C.insertLine('arrow') },
  { label: 'Double Arrow', action: () => C.insertLine('double') },
  { label: 'Curve', action: () => C.insertLine('curve') },
];

export const chartSubmenu = (): MenuItem[] => ([
  ['column', 'Column'], ['bar', 'Bar'], ['stackedColumn', 'Stacked Column'], ['line', 'Line'], ['area', 'Area'], ['pie', 'Pie'], ['doughnut', 'Doughnut'], ['scatter', 'Scatter'],
] as [ChartType, string][]).map(([t, l]) => ({ label: l, action: () => C.insertChart(t) }));

export const tableSubmenu = (): MenuItem[] => [[2, 2], [3, 3], [4, 4], [5, 3], [6, 4], [8, 5]].map(([r, c]) => ({ label: `${r} × ${c}`, action: () => C.insertTable(r, c) }));

export const layoutSubmenu = (apply: boolean): MenuItem[] => LAYOUTS.map((l) => ({ label: l.name, action: () => (apply ? C.applyLayout(l.id) : C.addSlide(l.id)) }));

export async function insertOnlineVideo() {
  const url = await promptDialog('Insert Video from Link', '', 'https://…/video.mp4 or YouTube link', 'Paste a YouTube or Vimeo link, or a direct link to a video or audio file (.mp4, .webm, .mp3…). Linked videos stream from their own address and use no storage.');
  if (url) await C.insertEmbed(url.trim());
}
async function insertImageUrl() {
  const url = await promptDialog('Insert Image from Web', '', 'https://…/image.jpg');
  if (url) C.insertImageFromUrl(url.trim());
}
async function renameObject() {
  const el = single();
  if (!el) return;
  const name = await promptDialog('Object Name', el.name, 'Name', 'Tip: start a name with “!!” (e.g. “!!logo”) to force Morph to match objects with the same name across slides.');
  if (name != null) C.renameSelection(name);
}

const textCmd = (cmd: string) => () => {
  if (getActiveEditor()) { execFormat(cmd); return; }
  const els = selectedElements();
  const first = els.find((e) => e.type === 'text' || (e.type === 'shape' && e.text));
  const st = first && (first.type === 'text' ? first.text.style : first.type === 'shape' ? first.text?.style : null);
  if (!st) return;
  if (cmd === 'bold') C.setTextStyle({ fontWeight: st.fontWeight >= 600 ? 400 : 700 });
  if (cmd === 'italic') C.setTextStyle({ italic: !st.italic });
  if (cmd === 'underline') C.setTextStyle({ underline: !st.underline });
  if (cmd === 'strikeThrough') C.setTextStyle({ strike: !st.strike });
};

export function fontSizeStep(dir: 1 | -1) {
  const els = selectedElements();
  const first = els.find((e) => e.type === 'text' || (e.type === 'shape' && e.text));
  const st = first && (first.type === 'text' ? first.text.style : first.type === 'shape' ? first.text?.style : null);
  if (!st) return;
  const steps = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96, 112, 128, 144, 160, 192, 224, 256, 288, 320];
  const cur = st.fontSize;
  const next = dir > 0 ? steps.find((s) => s > cur) ?? cur + 32 : [...steps].reverse().find((s) => s < cur) ?? Math.max(6, cur - 2);
  C.setTextStyle({ fontSize: next });
}

export function menuBar(): { title: string; items: () => MenuItem[] }[] {
  return [
    {
      title: 'File', items: () => [
        { label: 'New Presentation', shortcut: 'Mod+Alt+N', action: () => A.goHome() },
        { label: 'Open…', shortcut: 'Mod+O', action: () => A.openFromComputer() },
        'sep',
        { label: 'Save to Computer', shortcut: 'Mod+S', action: () => A.saveToComputer() },
        { label: 'Save a Copy As…', shortcut: 'Mod+Shift+S', action: () => A.saveToComputer(true) },
        { label: 'Rename…', action: () => A.renameDeck() },
        { label: 'Cloud Library…', action: () => openCloud() },
        'sep',
        { label: 'Share & Publish…', action: () => A.openShare() },
        { label: 'Export to PDF / Print…', shortcut: 'Mod+P', action: () => A.exportPdf() },
        'sep',
        { label: 'Close (All Presentations)', shortcut: 'Mod+Shift+W', action: () => A.goHome() },
      ],
    },
    {
      title: 'Edit', items: () => {
        const s = S();
        return [
          { label: 'Undo', shortcut: 'Mod+Z', disabled: !s.past.length, action: undo },
          { label: 'Redo', shortcut: 'Mod+Shift+Z', disabled: !s.future.length, action: redo },
          'sep',
          { label: 'Cut', shortcut: 'Mod+X', action: () => A.clipboardCommand('cut') },
          { label: 'Copy', shortcut: 'Mod+C', action: () => A.clipboardCommand('copy') },
          { label: 'Paste', shortcut: 'Mod+V', action: () => A.clipboardCommand('paste') },
          { label: 'Duplicate', shortcut: 'Mod+D', disabled: !hasSel(), action: () => C.duplicateSelection() },
          { label: 'Delete', disabled: !hasSel(), action: C.deleteSelection },
          'sep',
          { label: 'Copy Style', shortcut: 'Mod+Alt+C', disabled: !hasSel(), action: C.copyStyle },
          { label: 'Paste Style', shortcut: 'Mod+Alt+V', disabled: !hasSel() || !C.hasStyleClip(), action: C.pasteStyle },
          'sep',
          { label: 'Find & Replace…', shortcut: 'Mod+F', action: () => useUI.setState({ find: true }) },
          'sep',
          { label: 'Select All', shortcut: 'Mod+A', action: C.selectAll },
          { label: 'Deselect All', shortcut: 'Mod+Shift+A', action: () => select([]) },
        ];
      },
    },
    {
      title: 'Insert', items: () => [
        { label: 'New Slide', shortcut: 'Mod+M', action: () => C.addSlide() },
        { label: 'New Slide with Layout', submenu: layoutSubmenu(false) },
        'sep',
        { label: 'Text Box', shortcut: 'Mod+Shift+T', action: C.insertTextBox },
        { label: 'Shape', submenu: shapeSubmenu() },
        { label: 'Line', submenu: lineSubmenu() },
        { label: 'Liquid Glass Magnifier', action: C.insertGlassLens },
        'sep',
        { label: 'Image…', shortcut: 'Mod+Shift+I', action: C.chooseImage },
        { label: 'Image from Web…', action: insertImageUrl },
        { label: 'Video or Audio…', action: C.chooseMedia },
        { label: 'Video from Link…', action: insertOnlineVideo },
        'sep',
        { label: 'Table', submenu: tableSubmenu() },
        { label: 'Chart', submenu: chartSubmenu() },
        'sep',
        { label: 'Link…', shortcut: 'Mod+K', disabled: !getActiveEditor() && !hasSel(), action: () => (getActiveEditor() ? insertLinkAtSelection() : useEditor.setState({ inspector: 'format' })) },
      ],
    },
    {
      title: 'Slide', items: () => {
        const cur = currentSlide();
        return [
          { label: 'New Slide', shortcut: 'Mod+M', action: () => C.addSlide() },
          { label: 'Duplicate Slide', shortcut: 'Mod+Shift+D', action: () => C.duplicateSlides() },
          { label: 'Delete Slide', action: () => C.deleteSlides() },
          { label: cur?.hidden ? 'Unskip Slide' : 'Skip Slide', action: () => C.toggleSlideHidden() },
          'sep',
          { label: 'Layout', submenu: layoutSubmenu(true) },
          { label: 'Transition', submenu: TRANSITIONS.map((t) => ({ label: t.label, checked: cur?.transition.type === t.id, action: () => C.setTransition({ type: t.id }) })) },
          { label: 'Apply Transition to All Slides', action: C.applyTransitionToAll },
          { label: 'Preview Transition', shortcut: 'Mod+Alt+P', action: A.previewTransition },
          'sep',
          { label: 'Go to Previous Slide', shortcut: 'PageUp', action: () => goRel(-1) },
          { label: 'Go to Next Slide', shortcut: 'PageDown', action: () => goRel(1) },
        ];
      },
    },
    {
      title: 'Format', items: () => [
        { label: 'Bold', shortcut: 'Mod+B', action: textCmd('bold') },
        { label: 'Italic', shortcut: 'Mod+I', action: textCmd('italic') },
        { label: 'Underline', shortcut: 'Mod+U', action: textCmd('underline') },
        { label: 'Strikethrough', shortcut: 'Mod+Shift+X', action: textCmd('strikeThrough') },
        { label: 'Superscript', shortcut: 'Mod+.', disabled: !getActiveEditor(), action: () => execFormat('superscript') },
        { label: 'Subscript', shortcut: 'Mod+,', disabled: !getActiveEditor(), action: () => execFormat('subscript') },
        'sep',
        { label: 'Bigger', shortcut: 'Mod+Shift+.', action: () => fontSizeStep(1) },
        { label: 'Smaller', shortcut: 'Mod+Shift+,', action: () => fontSizeStep(-1) },
        'sep',
        { label: 'Align Text', submenu: (['left', 'center', 'right', 'justify'] as const).map((a) => ({ label: a[0].toUpperCase() + a.slice(1), shortcut: `Mod+Shift+${{ left: 'L', center: 'E', right: 'R', justify: 'J' }[a]}`, action: () => (getActiveEditor() ? execFormat({ left: 'justifyLeft', center: 'justifyCenter', right: 'justifyRight', justify: 'justifyFull' }[a]) : C.setTextStyle({ align: a })) })) },
        { label: 'Bulleted List', shortcut: 'Mod+Shift+8', action: () => (getActiveEditor() ? execFormat('insertUnorderedList') : C.setList('ul')) },
        { label: 'Numbered List', shortcut: 'Mod+Shift+7', action: () => (getActiveEditor() ? execFormat('insertOrderedList') : C.setList('ol')) },
        { label: 'No List', action: () => C.setList('none') },
        'sep',
        { label: 'Clear Formatting', shortcut: 'Mod+\\', action: () => (getActiveEditor() ? execFormat('removeFormat') : C.clearFormatting()) },
        { label: 'Copy Style', shortcut: 'Mod+Alt+C', action: C.copyStyle },
        { label: 'Paste Style', shortcut: 'Mod+Alt+V', action: C.pasteStyle },
      ],
    },
    {
      title: 'Arrange', items: () => {
        const sel = selectedElements();
        const n = sel.length;
        return [
          { label: 'Bring to Front', shortcut: 'Mod+Shift+]', disabled: !n, action: () => C.arrange('front') },
          { label: 'Bring Forward', shortcut: 'Mod+]', disabled: !n, action: () => C.arrange('forward') },
          { label: 'Send Backward', shortcut: 'Mod+[', disabled: !n, action: () => C.arrange('backward') },
          { label: 'Send to Back', shortcut: 'Mod+Shift+[', disabled: !n, action: () => C.arrange('back') },
          'sep',
          { label: 'Align Objects', disabled: !n, submenu: [
            { label: 'Left', action: () => C.align('left') }, { label: 'Center', action: () => C.align('hcenter') }, { label: 'Right', action: () => C.align('right') },
            'sep',
            { label: 'Top', action: () => C.align('top') }, { label: 'Middle', action: () => C.align('vcenter') }, { label: 'Bottom', action: () => C.align('bottom') },
          ] },
          { label: 'Distribute Objects', disabled: n < 3, submenu: [{ label: 'Horizontally', action: () => C.distribute('h') }, { label: 'Vertically', action: () => C.distribute('v') }] },
          { label: 'Make Same Size', disabled: n < 2, submenu: [{ label: 'Width', action: () => C.matchSize('w') }, { label: 'Height', action: () => C.matchSize('h') }, { label: 'Width and Height', action: () => C.matchSize('both') }] },
          'sep',
          { label: 'Flip Horizontally', disabled: !n, action: () => C.flip('h') },
          { label: 'Flip Vertically', disabled: !n, action: () => C.flip('v') },
          { label: 'Rotate 90° Right', disabled: !n, action: () => C.rotateBy(90) },
          { label: 'Rotate 90° Left', disabled: !n, action: () => C.rotateBy(-90) },
          'sep',
          { label: 'Group', shortcut: 'Mod+G', disabled: n < 2, action: C.group },
          { label: 'Ungroup', shortcut: 'Mod+Shift+G', disabled: !sel.some((e) => e.type === 'group'), action: C.ungroup },
          { label: 'Lock', shortcut: 'Mod+L', disabled: !n, action: () => C.setLocked(true) },
          { label: 'Unlock', shortcut: 'Mod+Alt+L', disabled: !sel.some((e) => e.locked), action: () => C.setLocked(false) },
          'sep',
          { label: 'Name Object…', disabled: n !== 1, action: renameObject },
        ];
      },
    },
    {
      title: 'View', items: () => {
        const s = S();
        const ap = useUI.getState().appearance;
        return [
          { label: 'Slide Navigator', checked: s.navigator, action: () => useEditor.setState({ navigator: !s.navigator }) },
          { label: 'Presenter Notes', checked: s.notes, shortcut: 'Mod+Alt+Shift+N', action: () => useEditor.setState({ notes: !s.notes }) },
          { label: 'Inspector', checked: !!s.inspector, shortcut: 'Mod+Alt+I', action: () => useEditor.setState({ inspector: s.inspector ? null : 'format' }) },
          'sep',
          { label: 'Show Grid', checked: useUI.getState().grid, shortcut: "Mod+'", action: () => setGrid('grid', !useUI.getState().grid) },
          { label: 'Snap to Grid', checked: useUI.getState().snapGrid, action: () => setGrid('snapGrid', !useUI.getState().snapGrid) },
          { label: 'Show Objects Off the Slide', checked: useUI.getState().offSlide, action: () => setGrid('offSlide', !useUI.getState().offSlide) },
          'sep',
          { label: 'Zoom In', shortcut: 'Mod+=', action: () => A.zoomBy(1.25) },
          { label: 'Zoom Out', shortcut: 'Mod+-', action: () => A.zoomBy(0.8) },
          { label: 'Fit Slide', shortcut: 'Mod+0', checked: s.zoom === 'fit', action: () => A.zoomTo('fit') },
          { label: 'Actual Size', shortcut: 'Mod+Alt+0', action: () => A.zoomTo(1) },
          'sep',
          { label: 'Appearance', submenu: [
            { label: 'System', checked: ap === 'system', action: () => setAppearance('system') },
            { label: 'Light', checked: ap === 'light', action: () => setAppearance('light') },
            { label: 'Dark', checked: ap === 'dark', action: () => setAppearance('dark') },
          ] },
        ];
      },
    },
    {
      title: 'Play', items: () => [
        { label: 'Play Slideshow', shortcut: 'Mod+Enter', action: () => A.play() },
        { label: 'Play from Beginning', shortcut: 'Mod+Shift+Enter', action: () => A.play(true) },
        { label: 'Play with Presenter View', shortcut: 'Mod+Alt+Enter', action: () => A.playWithPresenter() },
        'sep',
        { label: 'Preview Transition', shortcut: 'Mod+Alt+P', action: A.previewTransition },
      ],
    },
    {
      title: 'Help', items: () => [
        { label: 'Keyboard Shortcuts', shortcut: 'Mod+/', action: () => useUI.setState({ shortcuts: true }) },
        { label: 'How Morph Works', action: () => useUI.setState({ shortcuts: true }) },
      ],
    },
  ];
}

function goRel(d: number) {
  const s = S();
  const i = s.deck!.slides.findIndex((x) => x.id === s.slideId);
  const n = s.deck!.slides[i + d];
  if (n) useEditor.setState({ slideId: n.id, selection: [], slideSelection: [n.id], editingId: null });
}

export function elementMenu(): MenuItem[] {
  const sel = selectedElements();
  const n = sel.length;
  const e = sel[0];
  return [
    { label: 'Cut', shortcut: 'Mod+X', action: () => A.clipboardCommand('cut') },
    { label: 'Copy', shortcut: 'Mod+C', action: () => A.clipboardCommand('copy') },
    { label: 'Paste', shortcut: 'Mod+V', action: () => A.clipboardCommand('paste') },
    { label: 'Duplicate', shortcut: 'Mod+D', action: () => C.duplicateSelection() },
    { label: 'Delete', action: C.deleteSelection },
    'sep',
    e?.type === 'text' || (e?.type === 'shape') ? { label: 'Edit Text', action: () => useEditor.setState({ editingId: e.id }) } : null,
    e?.type === 'image' ? { label: 'Crop Image', action: () => useEditor.setState({ cropId: e.id }) } : null,
    e?.type === 'table' ? { label: 'Edit Table', action: () => useEditor.setState({ editingId: `${e.id}:0:0` }) } : null,
    e?.type === 'group' && n === 1 ? { label: 'Edit Objects in Group', shortcut: 'Enter', action: () => { enterGroup(e.id); select([e.children[e.children.length - 1].id]); } } : null,
    S().groupPath.length ? { label: 'Exit Group', shortcut: 'Escape', action: exitGroup } : null,
    { label: 'Name Object…', disabled: n !== 1, action: renameObject },
    { label: 'Add Animation', submenu: [
      { label: 'Fade In', action: () => C.addAnimation('entrance', 'fade') },
      { label: 'Fly In', action: () => C.addAnimation('entrance', 'flyIn') },
      { label: 'Zoom', action: () => C.addAnimation('entrance', 'zoom') },
      { label: 'Pop', action: () => C.addAnimation('entrance', 'pop') },
      'sep',
      { label: 'Pulse', action: () => C.addAnimation('emphasis', 'pulse') },
      { label: 'Spin', action: () => C.addAnimation('emphasis', 'spin') },
      'sep',
      { label: 'Fade Out', action: () => C.addAnimation('exit', 'fadeOut') },
      'sep',
      { label: 'More…', action: () => useEditor.setState({ inspector: 'animate' }) },
    ] },
    'sep',
    { label: 'Bring to Front', shortcut: 'Mod+Shift+]', action: () => C.arrange('front') },
    { label: 'Bring Forward', shortcut: 'Mod+]', action: () => C.arrange('forward') },
    { label: 'Send Backward', shortcut: 'Mod+[', action: () => C.arrange('backward') },
    { label: 'Send to Back', shortcut: 'Mod+Shift+[', action: () => C.arrange('back') },
    'sep',
    n > 1 ? { label: 'Group', shortcut: 'Mod+G', action: C.group } : null,
    sel.some((x) => x.type === 'group') ? { label: 'Ungroup', shortcut: 'Mod+Shift+G', action: C.ungroup } : null,
    sel.some((x) => x.locked) ? { label: 'Unlock', action: () => C.setLocked(false) } : { label: 'Lock', shortcut: 'Mod+L', action: () => C.setLocked(true) },
    'sep',
    { label: 'Copy Style', action: C.copyStyle },
    { label: 'Paste Style', disabled: !C.hasStyleClip(), action: C.pasteStyle },
  ];
}

export function canvasMenu(_p: Pt): MenuItem[] {
  const cur = currentSlide();
  return [
    { label: 'Paste', shortcut: 'Mod+V', action: () => A.clipboardCommand('paste') },
    { label: 'Select All', shortcut: 'Mod+A', action: C.selectAll },
    'sep',
    { label: 'Insert Text Box', action: C.insertTextBox },
    { label: 'Insert Shape', submenu: shapeSubmenu() },
    { label: 'Insert Image…', action: C.chooseImage },
    'sep',
    { label: 'Slide Layout', submenu: layoutSubmenu(true) },
    { label: 'Slide Background…', action: () => useEditor.setState({ inspector: 'format' }) },
    { label: 'Transition…', action: () => useEditor.setState({ inspector: 'animate' }) },
    'sep',
    { label: cur?.hidden ? 'Unskip Slide' : 'Skip Slide', action: () => C.toggleSlideHidden() },
  ];
}

export function slideMenu(): MenuItem[] {
  const s = S();
  const multi = s.slideSelection.length > 1;
  const cur = currentSlide();
  return [
    { label: 'New Slide', shortcut: 'Mod+M', action: () => C.addSlide() },
    { label: multi ? 'Duplicate Slides' : 'Duplicate Slide', shortcut: 'Mod+Shift+D', action: () => C.duplicateSlides() },
    { label: multi ? 'Delete Slides' : 'Delete Slide', action: () => C.deleteSlides() },
    'sep',
    { label: 'Cut', action: () => { C.copySelectionTo(null); C.deleteSlides(); } },
    { label: 'Copy', action: () => { select([]); C.copySelectionTo(null); } },
    { label: 'Paste', action: () => C.pasteFromMenu() },
    'sep',
    { label: cur?.hidden ? 'Unskip Slide' : 'Skip Slide', action: () => C.toggleSlideHidden() },
    { label: 'Layout', submenu: layoutSubmenu(true) },
    { label: 'Morph from Previous', checked: cur?.transition.type === 'morph', action: () => C.setTransition({ type: cur?.transition.type === 'morph' ? 'none' : 'morph' }) },
    'sep',
    { label: 'Play from This Slide', action: () => A.play() },
  ];
}
