import { useState } from 'react';

/** Real photography when uploaded; otherwise a quiet typographic tile (never stand-in artwork). */
export function FoodImage({ src, alt, className = '', sizes = '(min-width:768px) 33vw, 100vw', eager }: { src: string | null; alt: string; className?: string; sizes?: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return <div role="img" aria-label={alt} className={`grid place-items-center bg-line text-center text-muted ${className}`}><span className="px-1 text-[11px] leading-tight">{alt}</span></div>;
  return <img src={src} srcSet={`${src.replace('-1000.', '-400.')} 400w, ${src} 1000w`} sizes={sizes} alt={alt} loading={eager ? 'eager' : 'lazy'}
    decoding="async" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
}
