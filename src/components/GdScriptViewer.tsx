import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';

const RAW_GODOT_FILES = import.meta.glob('../../godot/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export const GdScriptViewer: React.FC = () => {
  const entries = useMemo(
    () =>
      Object.entries(RAW_GODOT_FILES)
        .map(([path, content]) => ({
          path: path.replace(/^.*\/godot\//, 'godot/'),
          content,
        }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    []
  );

  const [selected, setSelected] = useState(entries[0]?.path ?? '');
  const [copied, setCopied] = useState(false);
  const current = entries.find((e) => e.path === selected) ?? entries[0];

  const handleCopy = () => {
    if (!current) return;
    navigator.clipboard?.writeText(current.content).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  if (entries.length === 0) {
    return <div className="text-xs text-[#857e72]">No GDScript files loaded.</div>;
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-[230px_1fr] gap-3 min-h-[360px]">
      <div className="flex flex-col gap-1 border-r border-[#ece6da]/12 pr-2 max-h-[420px] overflow-y-auto">
        {entries.map((e) => (
          <button
            key={e.path}
            type="button"
            onClick={() => setSelected(e.path)}
            className={`text-left px-2.5 py-1.5 text-[11px] font-mono-num truncate cursor-pointer ${
              current?.path === e.path
                ? 'bg-[#2a3439] text-[#f0a449]'
                : 'text-[#bfb7a7] hover:bg-[#1a2226] hover:text-[#ece6da]'
            }`}
          >
            {e.path.replace(/^godot\//, '')}
          </button>
        ))}
      </div>
      <div className="flex flex-col min-w-0">
        <div className="flex items-center justify-between mb-2 gap-2">
          <span className="text-xs font-mono-num text-[#ece6da] truncate">{current?.path}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#253036] hover:bg-[#d9822b] hover:text-[#0d1113] text-[11px] text-[#ece6da] cursor-pointer shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        <pre className="flex-1 max-h-[380px] overflow-auto bg-[#0c1012] border border-[#ece6da]/12 p-3 text-[11px] leading-relaxed font-mono-num text-[#d7d1c5] select-text">
          {current?.content}
        </pre>
      </div>
    </div>
  );
};
