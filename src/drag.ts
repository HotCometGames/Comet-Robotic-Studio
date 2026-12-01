/** Internal HTML5 drag payload. Only an active drag from this editor is accepted. */
export const SCENE_NODE_MIME = 'application/x-comet-scene-node';
let activeId: string | null = null;
const MODULE_MIME = 'application/x-comet-module-definition';
let activeDefinition: string | null = null;
export function beginModuleDrag(transfer: DataTransfer, id: string) {
  activeDefinition = id;
  transfer.setData(MODULE_MIME, id);
  transfer.effectAllowed = 'copy';
}
export function draggedDefinition(transfer: DataTransfer) {
  return transfer.types.includes(MODULE_MIME) ? activeDefinition : null;
}
export function beginNodeDrag(transfer: DataTransfer, id: string) {
  activeId = id;
  transfer.setData(SCENE_NODE_MIME, id);
  transfer.effectAllowed = 'copyMove';
}
export function draggedNode(transfer: DataTransfer): string | null {
  return transfer.types.includes(SCENE_NODE_MIME) ? activeId : null;
}
export function finishNodeDrag() {
  activeId = null;
  activeDefinition = null;
}
