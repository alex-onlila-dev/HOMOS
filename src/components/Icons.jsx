const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

export const Logo = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" {...base}><circle cx="12" cy="4.5" r="2.5" /><path d="M12 7.5v7.5M7.5 10l4.5 2 4.5-2M9.5 21l2.5-6 2.5 6" /></svg>
);
export const Play = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z" /></svg>);
export const Pause = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base} strokeWidth="2.2"><path d="M8 5v14M16 5v14" /></svg>);
export const Search = () => (<svg width="16" height="16" viewBox="0 0 24 24" {...base} strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>);
export const Rotate = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>);
export const Plus = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base}><path d="M12 5v14M5 12h14" /></svg>);
export const Minus = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base}><path d="M5 12h14" /></svg>);
export const Reset = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base}><path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6" /></svg>);
export const Arrow = () => (<svg width="16" height="16" viewBox="0 0 24 24" {...base} strokeWidth="2.2"><path d="M5 12h14M13 6l6 6-6 6" /></svg>);
export const Move = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base}><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg>);
export const Close = () => (<svg width="18" height="18" viewBox="0 0 24 24" {...base} strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>);
