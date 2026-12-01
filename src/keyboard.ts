import { useEditor } from './store';

const held = new Set<string>();
export function releaseKeyboard() {
  held.clear();
  if (useEditor.getState().frame?.diagnostics)
    void window.studio.keyboard([]).catch((error) => useEditor.getState().setError(error));
}
export function captureKeyboard(codes: Set<string>) {
  const textField = (target: EventTarget | null) =>
    target instanceof Element &&
    !!target.closest('input, textarea, select, [contenteditable="true"]');
  const down = (event: KeyboardEvent) => {
    if (
      textField(event.target) ||
      useEditor.getState().status !== 'running' ||
      !codes.has(event.code)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (!held.has(event.code)) {
      held.add(event.code);
      void window.studio.keyboard([...held]).catch((error) => useEditor.getState().setError(error));
    }
  };
  const up = (event: KeyboardEvent) => {
    if (!held.delete(event.code)) return;
    event.preventDefault();
    void window.studio.keyboard([...held]).catch((error) => useEditor.getState().setError(error));
  };
  const focus = (event: FocusEvent) => {
    if (textField(event.target)) releaseKeyboard();
  };
  const visibility = () => {
    if (document.hidden) releaseKeyboard();
  };
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', releaseKeyboard);
  document.addEventListener('focusin', focus);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('blur', releaseKeyboard);
    document.removeEventListener('focusin', focus);
    document.removeEventListener('visibilitychange', visibility);
    releaseKeyboard();
  };
}
