import React, { useEffect, useState } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';
import { vaultApi } from '../services/vaultApi';

export default function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    vaultApi.getWindowState().then((s) => setMaximized(Boolean(s?.isMaximized))).catch(() => {});
    const unsub = vaultApi.onWindowMaximizedChange((isMax) => setMaximized(Boolean(isMax)));
    return () => unsub();
  }, []);

  return (
    <div className="flex items-center gap-1 app-no-drag">
      <button
        onClick={() => vaultApi.windowControl('minimize')}
        title="Minimize"
        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => vaultApi.windowControl('maximize')}
        title={maximized ? 'Restore' : 'Maximize'}
        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition"
      >
        {maximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
      </button>
      <button
        onClick={() => vaultApi.windowControl('close')}
        title="Close"
        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-rose-500/80 transition"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
