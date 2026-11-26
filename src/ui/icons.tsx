/** Small stroke icons for the chrome (24x24, currentColor). */
import type { ReactNode } from 'react';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
}

export const UndoIcon = () => <Svg><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></Svg>;
export const RedoIcon = () => <Svg><path d="m15 14 5-5-5-5" /><path d="M20 9H9a5 5 0 0 0 0 10h3" /></Svg>;
export const SelectIcon = () => <Svg><path d="M5 3l14 8-6 2-2 6z" /></Svg>;
export const EraseIcon = () => <Svg><path d="M20 20H9L4 15a2 2 0 0 1 0-3l8-8a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-8 8" /><path d="m8 9 7 7" /></Svg>;
export const FrameIcon = () => <Svg><rect x="4" y="5" width="16" height="14" rx="1" /><rect x="8" y="9" width="8" height="6" strokeDasharray="2 2" opacity="0.5" /></Svg>;
export const FillIcon = () => <Svg><rect x="4" y="5" width="16" height="14" rx="1" fill="currentColor" fillOpacity="0.45" /></Svg>;
export const RectIcon = () => <Svg><rect x="4" y="5" width="16" height="14" rx="1" strokeDasharray="3 2" /></Svg>;
export const TrashIcon = () => <Svg><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></Svg>;
export const GridIcon = () => <Svg><rect x="4" y="4" width="6" height="6" /><rect x="14" y="4" width="6" height="6" /><rect x="4" y="14" width="6" height="6" /><rect x="14" y="14" width="6" height="6" /></Svg>;
export const GridLinesIcon = () => <Svg><path d="M4 4h16v16H4z" /><path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" strokeWidth="1.5" /></Svg>;
export const RotateIcon = () => <Svg><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 4v5h-5" /></Svg>;
export const AoeIcon = () => <Svg><circle cx="12" cy="12" r="8" strokeDasharray="3 2" /><circle cx="12" cy="12" r="2" /></Svg>;
export const ListIcon = () => <Svg><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h1M4 12h1M4 18h1" /></Svg>;
export const WarnIcon = () => <Svg><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17v.5" /></Svg>;
export const ShareIcon = () => <Svg><path d="M12 15V3" /><path d="m7 8 5-5 5 5" /><path d="M5 12v8h14v-8" /></Svg>;
export const EyedropperIcon = () => <Svg><path d="m14 6 4 4" /><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L18 9l-3-3z" /><path d="M15 7 5 17l-1 3 3-1L17 9" /></Svg>;
export const MenuIcon = () => <Svg><path d="M4 7h16M4 12h16M4 17h16" /></Svg>;
export const PlusIcon = () => <Svg><path d="M12 5v14M5 12h14" /></Svg>;
export const MinusIcon = () => <Svg><path d="M5 12h14" /></Svg>;
export const FitIcon = () => <Svg><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></Svg>;
export const CloseIcon = () => <Svg><path d="M6 6l12 12M18 6 6 18" /></Svg>;
export const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"
    fill={filled ? 'currentColor' : 'none'} aria-hidden="true">
    <path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.3L12 17.5 6.5 20.4l1-6.3L3 9.7l6.2-.9z" />
  </svg>
);
