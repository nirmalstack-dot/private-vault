import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  AlertTriangle,
  Copy,
  Check,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { PrivateVaultLogo, VaultDoorIllustration } from '../../components/VaultBrandLogo';
import WindowControls from '../../components/WindowControls';
import { useVault } from '../../context/VaultContext';
import { vaultApi } from '../../services/vaultApi';
import { evaluatePasswordStrength } from '../../utils/format';

export default function AuthScreen() {
  const { authState, setAuthState, refreshVaultData, notify } = useVault();
  const isSetup = authState.isSetup;

  const [mode, setMode] = useState('default'); // 'default' | 'recovery' | 'recovery-created'
  const [displayName, setDisplayName] = useState('Vault Owner');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [generatedRecoveryKey, setGeneratedRecoveryKey] = useState('');
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [ackRecovery, setAckRecovery] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [unlockingAnim, setUnlockingAnim] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const strength = evaluatePasswordStrength(password);

  const completeUnlockTransition = async (status) => {
    setUnlockingAnim(true);
    await new Promise((r) => setTimeout(r, 780));
    setAuthState({
      loading: false,
      ...status,
      isUnlocked: true,
    });
    await refreshVaultData();
  };

  const handleCreateVault = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (password.length < 8) {
      setErrorMsg('Master password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await vaultApi.setupVault(password, displayName.trim() || 'Vault Owner');
      setGeneratedRecoveryKey(res.recoveryKey);
      setPassword('');
      setConfirmPassword('');
      setMode('recovery-created');
      notify('success', 'Vault Initialized', 'Save your recovery key before continuing.');
    } catch (err) {
      setErrorMsg(err.message || 'Failed to create vault.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlock = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!password) {
      setErrorMsg('Enter your master password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await vaultApi.unlockVault(password);
      if (!res.ok) {
        setErrorMsg(res.error || 'Authentication failed.');
        setSubmitting(false);
        return;
      }
      setPassword('');
      if (res.recoveryReport?.length > 0) {
        notify(
          'info',
          'Crash Recovery Completed',
          `Safely recovered ${res.recoveryReport.length} interrupted file transaction(s).`
        );
      }
      await completeUnlockTransition(res.status);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to unlock vault.');
      setSubmitting(false);
    }
  };

  const handleRecover = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!recoveryInput.trim()) {
      setErrorMsg('Enter your recovery key.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('New master password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await vaultApi.recoverWithKey(recoveryInput.trim(), password);
      if (!res.ok) {
        setErrorMsg(res.error || 'Invalid recovery key.');
        setSubmitting(false);
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setRecoveryInput('');
      notify('success', 'Master Password Reset', 'Your vault has been unlocked with your new password.');
      await completeUnlockTransition(res.status);
    } catch (err) {
      setErrorMsg(err.message || 'Recovery failed.');
      setSubmitting(false);
    }
  };

  const copyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(generatedRecoveryKey);
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="h-screen w-screen obsidian-ambient flex flex-col overflow-hidden select-none">
      {/* Frameless Top Title Bar */}
      <header className="h-12 px-4 flex items-center justify-between border-b border-white/5 app-drag shrink-0">
        <div className="flex items-center gap-2.5">
          <PrivateVaultLogo size={30} />
          <div>
            <span className="font-display font-bold text-sm text-white tracking-tight">PrivateVault</span>
            <span className="ml-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/30">
              v1.0.0 Pro
            </span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-400">
            <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_#F59E0B]" />
            <span>{isSetup ? 'Vault Locked' : 'First Launch Setup'}</span>
          </div>
          <WindowControls />
        </div>
      </header>

      {/* Center Content */}
      <main className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left: Animated Vault Door Visual */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-5 flex flex-col items-center text-center"
          >
            <VaultDoorIllustration unlocking={unlockingAnim} />
            <div className="mt-4 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/10 border border-violet-500/25 text-xs text-violet-300 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                <span>AES-256-GCM + scrypt Zero-Knowledge</span>
              </div>
              <h2 className="font-display text-xl font-bold text-white mt-2">
                {unlockingAnim
                  ? 'Decrypting Vault Session...'
                  : !isSetup
                  ? 'Create Your Encrypted Sanctuary'
                  : 'Your Private World, Protected.'}
              </h2>
              <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                All photos, videos, and documents are encrypted locally using streaming AES-256-GCM before touching disk.
              </p>
            </div>
          </motion.div>

          {/* Right: Auth Card */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-7 obsidian-card rounded-3xl p-7 sm:p-8"
          >
            <AnimatePresence mode="wait">
              {mode === 'recovery-created' ? (
                <motion.div
                  key="recovery-created"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-5"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                      <KeyRound className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                      <h1 className="font-display text-xl font-bold text-white">Save Your Recovery Key</h1>
                      <p className="text-xs text-slate-400">Shown only once — store this offline in a safe place.</p>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#090B12] border border-violet-500/35 p-4 flex items-center justify-between gap-3">
                    <code className="text-sm sm:text-base font-mono tracking-wider text-cyan-300 break-all">
                      {generatedRecoveryKey}
                    </code>
                    <button
                      type="button"
                      onClick={copyRecovery}
                      className="px-3 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 text-xs font-medium flex items-center gap-1.5 shrink-0 transition"
                    >
                      {copiedRecovery ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedRecovery ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 flex gap-3 text-xs text-amber-200/90 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      PrivateVault never stores your master password. If you forget your password and lose this recovery key, your encrypted files cannot be recovered.
                    </span>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ackRecovery}
                      onChange={(e) => setAckRecovery(e.target.checked)}
                      className="w-4 h-4 rounded accent-violet-500"
                    />
                    <span>I have safely recorded my recovery key offline.</span>
                  </label>

                  <button
                    type="button"
                    disabled={!ackRecovery}
                    onClick={async () => {
                      const status = await vaultApi.authStatus();
                      await completeUnlockTransition(status);
                    }}
                    className="w-full py-3 rounded-xl btn-vault-primary text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span>Enter PrivateVault</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </motion.div>
              ) : !isSetup ? (
                <motion.form
                  key="setup"
                  onSubmit={handleCreateVault}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-4"
                >
                  <div>
                    <h1 className="font-display text-2xl font-bold text-white">Welcome to PrivateVault</h1>
                    <p className="text-xs text-slate-400 mt-1">
                      Set a strong Master Password to generate your 256-bit local vault encryption key.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Vault Owner Name</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Alex Morgan"
                      className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Create Master Password</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters (letters, numbers, symbols)"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl obsidian-input text-sm"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {/* Strength bar */}
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <div className="flex-1 grid grid-cols-5 gap-1.5">
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <div
                            key={lvl}
                            className={`h-1.5 rounded-full transition-colors ${
                              strength.score >= lvl ? strength.color : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                      <span className={`text-[11px] font-semibold ${strength.text}`}>{strength.label}</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm Master Password</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter master password"
                      className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
                    />
                  </div>

                  <div className="rounded-xl bg-violet-500/8 border border-violet-500/20 p-3 text-[11px] text-slate-300 leading-relaxed">
                    <strong className="text-violet-300">Zero-Knowledge Notice:</strong> Forgotten passwords cannot recover encrypted files without your Recovery Key.
                  </div>

                  {errorMsg && (
                    <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl btn-vault-primary text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Lock className="w-4 h-4" />
                    <span>{submitting ? 'Generating Vault Keys...' : 'Create Encrypted Vault'}</span>
                  </button>
                </motion.form>
              ) : mode === 'recovery' ? (
                <motion.form
                  key="recover"
                  onSubmit={handleRecover}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h1 className="font-display text-xl font-bold text-white">Recover Vault Access</h1>
                      <p className="text-xs text-slate-400 mt-1">
                        Enter your recovery key to unwrap your vault key and set a new master password.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setMode('default');
                      }}
                      className="text-xs text-violet-300 hover:text-violet-200 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Back
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Recovery Key</label>
                    <input
                      type="text"
                      value={recoveryInput}
                      onChange={(e) => setRecoveryInput(e.target.value)}
                      placeholder="PVLT-XXXX-XXXX-XXXX-XXXX-XXXX"
                      className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm font-mono uppercase"
                      autoFocus
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">New Master Password</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm New Password</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
                    />
                  </div>

                  {errorMsg && (
                    <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl btn-vault-primary text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{submitting ? 'Verifying Recovery Key...' : 'Reset Password & Unlock'}</span>
                  </button>
                </motion.form>
              ) : (
                <motion.form
                  key="unlock"
                  onSubmit={handleUnlock}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-5"
                >
                  <div>
                    <div className="text-xs font-medium text-cyan-400 mb-1">Welcome back, {authState.displayName}</div>
                    <h1 className="font-display text-2xl font-bold text-white">Unlock PrivateVault</h1>
                    <p className="text-xs text-slate-400 mt-1">
                      Enter your master password to decrypt your vault session in memory.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Master Password</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter master password"
                        className="w-full pl-3.5 pr-10 py-3 rounded-xl obsidian-input text-sm"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || unlockingAnim}
                    className="w-full py-3 rounded-xl btn-vault-primary text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Lock className="w-4 h-4" />
                    <span>
                      {unlockingAnim ? 'Opening Vault...' : submitting ? 'Deriving Key (scrypt)...' : 'Unlock Vault'}
                    </span>
                  </button>

                  <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setMode('recovery');
                      }}
                      className="text-slate-400 hover:text-violet-300 transition"
                    >
                      Forgot password? Use Recovery Key
                    </button>
                    <span className="text-slate-500">Auto-lock: {authState.autoLockMinutes || 5} min</span>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </main>
    </div>
  );
}
