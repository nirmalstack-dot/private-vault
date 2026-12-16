import React from 'react';
import { motion } from 'framer-motion';

export function PrivateVaultLogo({ size = 38 }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="relative flex items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/25 via-purple-600/20 to-indigo-900/40 border border-violet-400/35 shadow-[0_0_24px_rgba(139,92,246,0.45)] shrink-0"
    >
      <svg viewBox="0 0 36 36" className="w-6 h-6" fill="none">
        <defs>
          <linearGradient id="pvShieldGrad" x1="4" y1="3" x2="32" y2="33" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C4B5FD" />
            <stop offset="50%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
        </defs>
        <path
          d="M18 3.5L6.5 8.2V17.4C6.5 24.8 11.4 30.7 18 32.8C24.6 30.7 29.5 24.8 29.5 17.4V8.2L18 3.5Z"
          fill="url(#pvShieldGrad)"
          fillOpacity="0.22"
          stroke="url(#pvShieldGrad)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect
          x="13"
          y="16.5"
          width="10"
          height="8"
          rx="2.2"
          fill="#8B5CF6"
          stroke="#E9D5FF"
          strokeWidth="1.3"
        />
        <path
          d="M15 16.5V14.2C15 12.54 16.34 11.2 18 11.2C19.66 11.2 21 12.54 21 14.2V16.5"
          stroke="#E9D5FF"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="18" cy="20.5" r="1.1" fill="#090B12" />
      </svg>
    </div>
  );
}

/**
 * Animated 3D-style Vault Door SVG used both on the Authentication/Unlock screen
 * and as a hero visual on the Overview Command Center.
 */
export function VaultDoorIllustration({ unlocking = false, compact = false }) {
  const sizeClass = compact ? 'w-56 h-56' : 'w-64 h-64';
  return (
    <div className={`relative ${sizeClass} flex items-center justify-center select-none pointer-events-none`}>
      {/* Ambient violet & cyan glow aura */}
      <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-violet-600/35 via-purple-500/20 to-cyan-400/25 blur-2xl" />
      <motion.svg
        viewBox="0 0 240 240"
        className="w-full h-full relative z-10 drop-shadow-[0_12px_36px_rgba(139,92,246,0.45)]"
        animate={unlocking ? { rotate: 120, scale: 1.06 } : { rotate: 0, scale: 1 }}
        transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
      >
        <defs>
          <radialGradient id="doorMetal" cx="40%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#3B2E66" />
            <stop offset="55%" stopColor="#1B1F33" />
            <stop offset="100%" stopColor="#0C0E18" />
          </radialGradient>
          <linearGradient id="ringGlow" x1="0" y1="0" x2="240" y2="240" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A78BFA" />
            <stop offset="50%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
        </defs>

        {/* Outer vault frame */}
        <circle cx="120" cy="120" r="106" fill="#0D101B" stroke="url(#ringGlow)" strokeWidth="2.5" strokeOpacity="0.65" />
        <circle cx="120" cy="120" r="96" fill="url(#doorMetal)" stroke="rgba(255,255,255,0.1)" strokeWidth="1.5" />

        {/* Locking bolts around perimeter */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <g key={deg} transform={`rotate(${deg} 120 120)`}>
            <rect
              x="114"
              y="18"
              width="12"
              height="18"
              rx="3"
              fill="#262C45"
              stroke="rgba(167, 139, 250, 0.45)"
              strokeWidth="1.2"
            />
          </g>
        ))}

        {/* Rotating wheel spokes */}
        <motion.g
          animate={unlocking ? { rotate: 180 } : { rotate: [0, 6, 0, -6, 0] }}
          transition={
            unlocking
              ? { duration: 0.7, ease: 'easeInOut' }
              : { duration: 10, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ transformOrigin: '120px 120px' }}
        >
          <circle cx="120" cy="120" r="68" fill="none" stroke="url(#ringGlow)" strokeWidth="4" strokeOpacity="0.55" />
          {[0, 60, 120, 180, 240, 300].map((deg) => (
            <g key={deg} transform={`rotate(${deg} 120 120)`}>
              <rect x="115.5" y="54" width="9" height="42" rx="4" fill="#323859" stroke="#A78BFA" strokeOpacity="0.4" />
              <circle cx="120" cy="52" r="6" fill="#8B5CF6" />
            </g>
          ))}
        </motion.g>

        {/* Center core & keyhole */}
        <circle cx="120" cy="120" r="34" fill="#121524" stroke="url(#ringGlow)" strokeWidth="3" />
        <circle cx="120" cy="120" r="24" fill="#090B12" stroke="rgba(34, 211, 238, 0.35)" strokeWidth="1.5" />
        <circle cx="120" cy="114" r="6" fill="#A78BFA" />
        <path d="M116.5 117L115 132H125L123.5 117Z" fill="#A78BFA" />
      </motion.svg>
    </div>
  );
}
