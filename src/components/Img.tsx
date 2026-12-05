import { useEffect, useState } from 'react';
import type { Animal } from '../types';
import { placeholder, sized } from '../utils';

/** Image that falls back to a drawn placeholder if the photo cannot load. */
export function Img({ src, animal, alt = '', w }: { src: string; animal: Pick<Animal, 'Animal ID' | 'Species'>; alt?: string; w?: number }) {
  const url = w ? sized(src, w) : src;
  const [s, setS] = useState(url);
  useEffect(() => { setS(url); }, [url]);
  return <img loading="lazy" decoding="async" src={s} alt={alt} onError={() => setS(placeholder(animal, 'Photo unavailable'))} />;
}
