import { useEditor, toast, currentSlide } from '../store/editor';
import { useUI } from '../store/ui';
import { saveDeckToFile, openDeckFile } from '../io/file';
import { saveDoc } from '../io/db';
import { navigate } from '../router';
import { promptDialog, alertDialog } from '../ui/Dialog';
import { update } from '../store/editor';
import { getActiveEditor } from './TextEditor';
import { makeDeck } from '../model/defaults';

const S = () => useEditor.getState();

/** Enter full screen synchronously (must run inside the click/key handler). */
export function enterFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
}

export function play(fromStart = false) {
  const s = S();
  if (!s.deck) return;
  enterFullscreen();
  useEditor.setState({ editingId: null });
  const idx = fromStart ? 0 : s.deck.slides.findIndex((x) => x.id === s.slideId);
  useUI.setState({ playing: { start: Math.max(0, idx), presenter: false } });
}

export function playWithPresenter(fromStart = false) {
  const s = S();
  if (!s.deck) return;
  useEditor.setState({ editingId: null });
  void flushSave(); // the audience window reads the saved presentation
  const idx = fromStart ? 0 : s.deck.slides.findIndex((x) => x.id === s.slideId);
  useUI.setState({ playing: { start: Math.max(0, idx), presenter: true } });
}

export async function flushSave() {
  const d = S().deck;
  if (!d) return;
  useEditor.setState({ saveState: 'saving' });
  try { await saveDoc(d); if (S().deck === d) useEditor.setState({ saveState: 'saved' }); }
  catch { useEditor.setState({ saveState: 'error' }); }
}

export async function saveToComputer(saveAs = false) {
  const d = S().deck;
  if (!d) return;
  try {
    const name = await saveDeckToFile(d, saveAs);
    if (name) toast(`Saved “${name}”`);
  } catch (e) {
    console.error(e);
    toast('Could not save the file.');
  }
}

export async function openFromComputer() {
  try {
    const d = await openDeckFile();
    if (d) navigate(`/edit/${d.id}`);
  } catch (e) {
    alertDialog({ title: 'Couldn’t open the file', message: (e as Error).message, buttons: [{ label: 'OK', value: 'ok', primary: true }] });
  }
}

export async function newPresentation(themeId = 'white') {
  const d = makeDeck(themeId);
  await saveDoc(d);
  navigate(`/edit/${d.id}`);
}

export async function renameDeck() {
  const d = S().deck;
  if (!d) return;
  const name = await promptDialog('Rename Presentation', d.title);
  if (name != null && name.trim()) update((x) => { x.title = name.trim(); });
}

export function goHome() {
  flushSave().then(() => navigate('/'));
}

export function exportPdf() {
  useEditor.setState({ editingId: null });
  useUI.setState({ printing: true });
}

export function openShare() { useUI.setState({ share: true }); }

export function zoomBy(f: number) {
  const s = S();
  const z = Math.max(0.1, Math.min(4, s.scale * f));
  useEditor.setState({ zoom: Math.round(z * 100) / 100 });
}
export function zoomTo(z: number | 'fit') { useEditor.setState({ zoom: z }); }

export function toggleInspector(tab: 'format' | 'animate' | 'document') {
  const cur = S().inspector;
  useEditor.setState({ inspector: cur === tab ? null : tab });
}

export function previewTransition() {
  if (!currentSlide()) return;
  useEditor.setState((s) => ({ previewToken: s.previewToken + 1 }));
}

/** Edit-menu actions use the native clipboard events so they work with OS clipboard. */
export function clipboardCommand(cmd: 'copy' | 'cut' | 'paste') {
  const ed = getActiveEditor();
  if (ed) { ed.focus(); document.execCommand(cmd); return; }
  if (cmd === 'paste') { import('./commands').then((m) => m.pasteFromMenu()); return; }
  // execCommand('copy') fires our document copy handler.
  const ok = document.execCommand(cmd);
  if (!ok) import('./commands').then((m) => { m.copySelectionTo(null); if (cmd === 'cut') m.deleteSelection(); });
}
