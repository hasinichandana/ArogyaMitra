import { useEffect, useState } from 'react';
import { Dumbbell, Utensils } from 'lucide-react';

export default function SmartImage({
  src,
  fallbackSrc = null,
  kind = 'food',
  alt = '',
  className = 'h-16 w-16 rounded-xl object-cover',
}) {
  const sanitizedInitial =
    src && typeof src === 'string' && !src.endsWith('.svg') ? src : null;
  const sanitizedFallback =
    fallbackSrc && typeof fallbackSrc === 'string' && !fallbackSrc.endsWith('.svg')
      ? fallbackSrc
      : null;

  const [currentSrc, setCurrentSrc] = useState(sanitizedInitial || sanitizedFallback);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setCurrentSrc(sanitizedInitial || sanitizedFallback);
    setFailed(false);
  }, [sanitizedInitial, sanitizedFallback]);

  if (!currentSrc || failed) {
    const FallbackIcon = kind === 'exercise' ? Dumbbell : Utensils;
    return (
      <div
        role="img"
        aria-label={alt || (kind === 'exercise' ? 'Exercise' : 'Food')}
        className={`flex items-center justify-center bg-slate-100 text-slate-400 ${className}`}
      >
        <FallbackIcon className="h-5 w-5" />
      </div>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (sanitizedFallback && currentSrc !== sanitizedFallback) {
          setCurrentSrc(sanitizedFallback);
        } else {
          setFailed(true);
        }
      }}
      className={className}
    />
  );
}
