import { useEffect, useRef } from 'react';
import type { VideoTileData } from '../../types';

interface MediaTileProps {
  tile: VideoTileData;
  rowIndex: number;
  colIndex: number;
}

export function MediaTile({
  tile,
  rowIndex,
  colIndex
}: MediaTileProps) {
  const videoRef =
    useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;

    if (!video) return;

    video.defaultMuted = true;
    video.muted = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');

    const attemptPlay = () => {
      const playPromise = video.play();

      if (playPromise !== undefined) {
        playPromise.catch(() => {
          // Browser may block autoplay until interaction.
        });
      }
    };

    attemptPlay();

    video.addEventListener(
      'canplay',
      attemptPlay
    );

    video.addEventListener(
      'loadeddata',
      attemptPlay
    );

    return () => {
      video.removeEventListener(
        'canplay',
        attemptPlay
      );

      video.removeEventListener(
        'loadeddata',
        attemptPlay
      );
    };
  }, [tile.localSrc]);

  const gradientClass =
    rowIndex === 0
      ? 'bg-gradient-to-t from-black/60 via-transparent to-black/20'
      : 'bg-gradient-to-b from-black/60 via-transparent to-black/30';

  return (
    <div
      id={tile.id}
      className="relative rounded-xl sm:rounded-2xl md:rounded-3xl overflow-hidden media-card-shadow bg-black/40 group w-full h-full"
      data-category={tile.category}
      title={tile.title}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        poster={tile.poster}
        onCanPlay={(e) =>
          e.currentTarget
            .play()
            .catch(() => {})
        }
        className="w-full h-full object-cover brightness-[0.9] contrast-[1.05] transition-transform duration-700 group-hover:scale-105"
        aria-label={tile.alt}
      >
        <source
          src={tile.localSrc}
          type="video/mp4"
        />

        <source
          src={tile.remoteSrc}
          type="video/mp4"
        />
      </video>

      <div
        className={`absolute inset-0 ${gradientClass} pointer-events-none transition-opacity duration-300 group-hover:opacity-40`}
      />
    </div>
  );
}