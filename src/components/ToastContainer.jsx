import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { useVault } from '../context/VaultContext';

const STYLES = {
  success: {
    icon: CheckCircle2,
    border: 'border-emerald-500/35',
    iconColor: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
  },
  error: {
    icon: XCircle,
    border: 'border-rose-500/40',
    iconColor: 'text-rose-400',
    bg: 'bg-rose-500/10',
  },
  warning: {
    icon: AlertTriangle,
    border: 'border-amber-500/40',
    iconColor: 'text-amber-400',
    bg: 'bg-amber-500/10',
  },
  info: {
    icon: Info,
    border: 'border-cyan-500/35',
    iconColor: 'text-cyan-400',
    bg: 'bg-cyan-500/10',
  },
};

export default function ToastContainer() {
  const { toasts, dismissToast } = useVault();

  return (
    <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none">
      <AnimatePresence>
        {toasts.map((toast) => {
          const cfg = STYLES[toast.type] || STYLES.info;
          const Icon = cfg.icon;
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto obsidian-card ${cfg.border} rounded-2xl p-3.5 flex items-start gap-3 shadow-2xl`}
            >
              <div className={`w-8 h-8 rounded-xl ${cfg.bg} flex items-center justify-center shrink-0 mt-0.5`}>
                <Icon className={`w-4 h-4 ${cfg.iconColor}`} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-100 leading-tight">{toast.title}</p>
                {toast.message && (
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed break-words">{toast.message}</p>
                )}
              </div>
              <button
                onClick={() => dismissToast(toast.id)}
                className="text-slate-500 hover:text-slate-200 transition p-1 rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
