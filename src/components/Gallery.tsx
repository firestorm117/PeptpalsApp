import { useEffect, useRef, useState } from 'react';
import type { Animal, Photo } from '../types';
import { fmtDate, placeholder } from '../utils';
import { Img } from './Img';

interface Props { animal: Animal; photos: Photo[]; onIndex(i: number): void }

/** Swipeable photo gallery: native scroll snap, arrow buttons, keyboard and thumbnails. */
export function Gallery({ animal, photos, onIndex }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  // Only the photo on screen and its neighbours are downloaded. The rest wait until you swipe to them.
  const [opened, setOpened] = useState<number[]>([0, 1]);
  const slides: Partial<Photo>[] = photos.length ? photos : [{ 'Photo URL': placeholder(animal, ''), Caption: 'No photos yet' }];
  const n = slides.length;

  useEffect(() => { onIndex(i); }, [i, onIndex]);
  useEffect(() => { setOpened(o => [...new Set([...o, i - 1, i, i + 1])]); }, [i]);
  useEffect(() => { setI(0); setOpened([0, 1]); track.current?.scrollTo({ left: 0 }); }, [animal['Animal ID'], photos.length]);

  const show = (k: number) => {
    const next = (k + n) % n;
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: el.clientWidth * next, behavior: reduce ? 'auto' : 'smooth' });
    setI(next);
  };

  return (
    <>
      <div className="gal">
        <div
          className="track"
          ref={track}
          tabIndex={0}
          aria-label="Photos"
          onScroll={e => { const el = e.currentTarget; const k = Math.round(el.scrollLeft / el.clientWidth); if (k !== i) setI(k); }}
          onKeyDown={e => { if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); }}
        >
          {slides.map((p, k) => (
            <div className="slide" key={p['Photo ID'] ?? k}>
              {opened.includes(k) ? <Img src={p['Photo URL'] ?? ''} animal={animal} alt={p.Caption ?? ''} w={1200} /> : <div className="slide-wait" aria-hidden="true" />}
              <div className="cap">
                {[p.Caption, fmtDate(p['Date Taken']), p.Primary === 'Yes' ? 'Cover' : ''].filter(Boolean).join(' · ')}
              </div>
            </div>
          ))}
        </div>
        {n > 1 && (
          <>
            <button className="gbtn p" aria-label="Previous photo" onClick={() => show(i - 1)}>‹</button>
            <button className="gbtn n" aria-label="Next photo" onClick={() => show(i + 1)}>›</button>
          </>
        )}
      </div>
      {photos.length > 1 && (
        <div className="thumbs">
          {photos.map((p, k) => (
            <button key={p['Photo ID']} className={k === i ? 'on' : ''} aria-label={`Photo ${k + 1}`} onClick={() => show(k)}>
              <Img src={p['Photo URL']} animal={animal} w={160} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
