export function formatBytes(bytes = 0) {
  const num = Number(bytes || 0);
  if (num === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  const val = num / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds = 0) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeTime(isoString) {
  if (!isoString) return 'Just now';
  const normalized = isoString.includes('T') ? isoString : isoString.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoString;

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} hr ago`;
  if (diffSec < 172800) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function evaluatePasswordStrength(password = '') {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (!password) return { score: 0, label: 'Empty', color: 'bg-slate-700', text: 'text-slate-400' };
  if (score <= 2) return { score, label: 'Weak', color: 'bg-rose-500', text: 'text-rose-400' };
  if (score === 3) return { score, label: 'Moderate', color: 'bg-amber-500', text: 'text-amber-400' };
  if (score === 4) return { score, label: 'Strong', color: 'bg-cyan-400', text: 'text-cyan-300' };
  return { score, label: 'Military-Grade', color: 'bg-emerald-500', text: 'text-emerald-400' };
}

export const FILE_STATUS_BADGE = {
  HIDDEN: { label: 'Hidden', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  ENCRYPTED: { label: 'Encrypted', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  SOURCE_REMOVAL_PENDING: { label: 'Confirm Remove', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  RESTORING: { label: 'Restoring', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  RESTORED: { label: 'Restored', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  TRASHED: { label: 'Trashed', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  FAILED: { label: 'Failed', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
};
