import React from 'react';

interface VaultAppIconProps {
  className?: string;
}

export const VaultAppIcon: React.FC<VaultAppIconProps> = ({ className = 'w-9 h-9' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="dcpVaultBg" x1="8" y1="6" x2="58" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0f172a" />
        <stop offset="55%" stopColor="#1e1b4b" />
        <stop offset="100%" stopColor="#0f766e" />
      </linearGradient>
      <linearGradient id="dcpVaultRing" x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#5eead4" />
        <stop offset="100%" stopColor="#818cf8" />
      </linearGradient>
    </defs>

    <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#dcpVaultBg)" />
    <rect
      x="3.5"
      y="3.5"
      width="57"
      height="57"
      rx="13.5"
      stroke="#ffffff"
      strokeOpacity="0.18"
      strokeWidth="1.5"
    />

    <circle cx="32" cy="32" r="19" stroke="url(#dcpVaultRing)" strokeWidth="3.25" />

    <line x1="32" y1="9.5" x2="32" y2="15" stroke="#5eead4" strokeWidth="3" strokeLinecap="round" />
    <line x1="54.5" y1="32" x2="49" y2="32" stroke="#5eead4" strokeWidth="3" strokeLinecap="round" />
    <line x1="32" y1="54.5" x2="32" y2="49" stroke="#5eead4" strokeWidth="3" strokeLinecap="round" />
    <line x1="9.5" y1="32" x2="15" y2="32" stroke="#5eead4" strokeWidth="3" strokeLinecap="round" />

    <rect x="22" y="23.5" width="20" height="3.6" rx="1.8" fill="#ffffff" />
    <rect x="22" y="30.2" width="14" height="3.6" rx="1.8" fill="#99f6e4" />
    <rect x="22" y="36.9" width="20" height="3.6" rx="1.8" fill="#ffffff" />
    <circle cx="40.5" cy="32" r="2.6" fill="#2dd4bf" />
  </svg>
);
