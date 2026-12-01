import { FileCode2 } from 'lucide-react';
import { useEditor } from '../store';
import { openScript, reloadScripts } from '../scriptActions';
import { requestRenameScript } from '../moduleCreation';
import type { ScriptAsset } from '../../shared/scriptAssets';

export function ScriptAssetCard({ asset }: { asset: ScriptAsset }) {
  const editing = useEditor((s) => s.status === 'editing');
  return (
    <button
      className="asset-card script-file-card"
      data-script-asset-id={asset.id}
      aria-label={`Open script ${asset.name}.js`}
      disabled={!editing}
      title="Open project and script in your code editor. Right-click to rename."
      onClick={() => void openScript(asset.id)}
      onContextMenu={(event) => {
        event.preventDefault();
        requestRenameScript(asset.id);
      }}
    >
      <div className="asset-preview script">
        <FileCode2 size={44} strokeWidth={1.3} />
      </div>
      <strong>{asset.name}.js</strong>
    </button>
  );
}
export function ReloadScriptsButton() {
  const editing = useEditor((s) => s.status === 'editing');
  return (
    <button
      disabled={!editing}
      onClick={() => void reloadScripts().catch((error) => useEditor.getState().setError(error))}
    >
      Reload script files
    </button>
  );
}
