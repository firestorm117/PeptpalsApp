import { useEffect, useState } from 'react';
import type { Animal } from '../types';
import { placeholder } from '../utils';

/** Image that falls back to a drawn placeholder if the photo cannot load. */
export function Img({ src, animal, alt = '' }: { src: string; animal: Pick<Animal, 'Animal ID' | 'Species'>; alt?: string }) {
  const [s, setS] = useState(src);
  useEffect(() => { setS(src); }, [src]);
  return <img loading="lazy" src={s} alt={alt} onError={() => setS(placeholder(animal, 'Photo unavailable'))} />;
}
