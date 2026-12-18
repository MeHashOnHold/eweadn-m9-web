import { memo, useId } from 'react';

// Original vector in the reference photograph's coordinate space. The view box uses 62.5:118.
const parts = [
  { slot: 0, label: 'Left click', surface: 'left', outline: 'M375 101 C349 107 291 127 266 134 C252 142 255 217 258 276 C260 307 264 350 271 377 Q278 400 293 398 L398 398 L398 339 Q371 339 370 323 L373 158 Z' },
  { slot: 1, label: 'Right click', surface: 'right', outline: 'M425 101 C453 106 513 129 538 135 Q551 143 549 219 Q547 311 529 375 Q523 400 507 399 L403 398 L403 339 Q429 339 430 321 L426 155 Z' },
  { slot: 2, label: 'Middle click', surface: 'wheel', outline: 'M387 162 Q388 158 394 158 H409 Q415 158 415 162 L415 231 Q414 237 408 237 H392 Q387 237 386 231 Z' },
  { slot: 5, label: 'Forward button', surface: 'side', outline: 'M251 279 Q244 277 245 287 L248 347 Q249 359 254 358 L257 352 L253 285 Q253 281 251 279 Z' },
  { slot: 6, label: 'Back button', surface: 'side', outline: 'M255 375 Q249 377 250 386 L251 442 Q252 454 258 455 Q263 455 264 445 L262 384 Q260 374 255 375 Z' },
  { slot: 3, label: 'DPI button', surface: 'dpi', outline: 'M400 259 Q410 259 410 269 L410 301 Q410 312 401 312 Q391 312 391 303 L391 269 Q391 260 400 259 Z' },
] as const;

const wheelRibs = Array.from({ length: 21 }, (_, index) => Number((151 + index * 4.4).toFixed(2)));
const wheelTreadDarkPath = wheelRibs.map((y) => `M385 ${y} H417`).join(' ');
const wheelTreadLightPath = wheelRibs.map((y) => `M386 ${Number((y + 1.2).toFixed(2))} H415`).join(' ');

interface BaseProps {
  id: string;
  connected: boolean;
}

const MouseArtworkBase = memo(function MouseArtworkBase({ id, connected }: BaseProps) {
  const paint = (name: string) => `url(#${id}-${name})`;

  return (
    <svg
      className="mouse-artwork mouse-artwork-base"
      viewBox="240 97 322 607.936"
      width="625"
      height="1180"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}-shell`} x1="0" x2="1" y1=".55" y2=".6">
          <stop stopColor="#293d54" />
          <stop offset=".17" stopColor="#101823" />
          <stop offset=".57" stopColor="#171e2a" />
          <stop offset=".82" stopColor="#35415b" />
          <stop offset="1" stopColor="#0b1018" />
        </linearGradient>
        <radialGradient id={`${id}-heel`} cx=".56" cy=".35" r=".72">
          <stop offset=".48" stopColor="#080a0d" stopOpacity="0" />
          <stop offset=".91" stopColor="#080a0d" stopOpacity=".55" />
          <stop offset="1" stopColor="#080a0d" stopOpacity=".85" />
        </radialGradient>
        <radialGradient id={`${id}-left`} cx=".61" cy=".65" r=".78">
          <stop stopColor="#303e54" /><stop offset=".76" stopColor="#1a2434" /><stop offset="1" stopColor="#111925" />
        </radialGradient>
        <radialGradient id={`${id}-right`} cx=".52" cy=".62" r=".7">
          <stop stopColor="#485272" /><stop offset=".59" stopColor="#253148" /><stop offset="1" stopColor="#131d2d" />
        </radialGradient>
        <linearGradient id={`${id}-recess`} x1="0" x2="1">
          <stop stopColor="#0c0d0e" /><stop offset=".17" stopColor="#444647" />
          <stop offset=".27" stopColor="#25272a" /><stop offset=".88" stopColor="#2b2d2f" /><stop offset="1" stopColor="#0d0e10" />
        </linearGradient>
        <linearGradient id={`${id}-wheel`} x1="0" x2="1">
          <stop stopColor="#91a4bc" /><stop offset=".21" stopColor="#516680" />
          <stop offset=".63" stopColor="#263447" /><stop offset="1" stopColor="#0e1622" />
        </linearGradient>
        <linearGradient id={`${id}-side`} x1="0" x2="1">
          <stop stopColor="#7389a1" /><stop offset=".43" stopColor="#36485d" /><stop offset="1" stopColor="#151f2c" />
        </linearGradient>
        <linearGradient id={`${id}-dpi`} x1="0" x2="1">
          <stop stopColor="#7990aa" /><stop offset=".24" stopColor="#43546d" /><stop offset="1" stopColor="#243044" />
        </linearGradient>
        <linearGradient id={`${id}-seam`} x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#9eb4d5" stopOpacity=".73" />
          <stop offset=".48" stopColor="#8197b3" stopOpacity=".35" />
          <stop offset="1" stopColor="#101728" stopOpacity=".9" />
        </linearGradient>
        <path
          id={`${id}-outline`}
          d="M398 99 C363 100 302 123 269 132 Q251 136 249 180 C245 224 247 283 254 331 Q257 375 255 412 C254 445 241 486 242 543 C243 636 305 703 400 703 C490 704 558 640 560 546 C561 487 548 443 547 413 C545 379 549 337 553 294 Q560 214 551 169 Q549 137 532 132 C487 118 430 96 398 99 Z"
        />
      </defs>
      <use href={`#${id}-outline`} fill={paint('shell')} stroke={paint('seam')} strokeWidth="2.6" />
      <use href={`#${id}-outline`} fill={paint('heel')} />
      <path
        d="M379 101 Q401 96 422 101 L425 319 Q426 336 414 336 H386 Q372 336 373 320 Z"
        fill={paint('recess')}
        stroke="#111315"
        strokeWidth="3"
      />
      <path d="M385 154 Q400 152 416 154 L419 236 Q403 242 382 237 Z" fill="#080d16" />
      <rect className="mouse-link-led" data-connected={connected} x="391" y="136" width="21" height="5" rx="2.5" />
      {parts.map(({ slot, surface, outline }) => (
        <g key={slot}>
          <path d={outline} transform="translate(0 3)" fill="#080d17" />
          <path d={outline} fill={paint(surface)} stroke={paint('seam')} strokeWidth={slot < 2 ? 1.45 : 1.1} />
        </g>
      ))}
    </svg>
  );
});

interface OverlayProps {
  id: string;
  held: number;
  pulsed: number;
  selectedSlot: number | null;
  wheelDirection: 'up' | 'down' | null;
  onSelect?: (slot: number) => void;
}

const MouseArtworkOverlay = memo(function MouseArtworkOverlay({
  id,
  held,
  pulsed,
  selectedSlot,
  wheelDirection,
  onSelect,
}: OverlayProps) {
  return (
    <svg
      className="mouse-artwork mouse-artwork-overlay"
      data-scroll={wheelDirection ?? undefined}
      viewBox="240 97 322 607.936"
      width="625"
      height="1180"
      role={onSelect ? 'group' : 'img'}
      aria-label="Eweadn M9 Mini-Ultra, overhead view"
    >
      <defs>
        <clipPath id={`${id}-wheel-ribs`}>
          <path d={parts[2].outline} />
        </clipPath>
      </defs>
      <path className="mouse-wheel-well" d="M385 154 Q400 152 416 154 L419 236 Q403 242 382 237 Z" fill="none" />
      <path d="M384 160 L384 232 M418 160 L418 232" stroke="#728eaf" strokeOpacity=".65" strokeWidth="1.4" />
      <g clipPath={`url(#${id}-wheel-ribs)`} aria-hidden="true">
        <g className="mouse-wheel-tread">
          <path d={wheelTreadDarkPath} stroke="#0e1723" strokeWidth="1.5" />
          <path d={wheelTreadLightPath} stroke="#a0b3ce" strokeOpacity=".6" strokeWidth="1" />
        </g>
      </g>
      {parts.map(({ slot, label, outline }) => (
        <g
          key={slot}
          className="mouse-key-control"
          role={onSelect ? 'button' : undefined}
          tabIndex={onSelect ? 0 : undefined}
          aria-label={onSelect ? `Edit ${label}` : undefined}
          aria-hidden={!onSelect || undefined}
          onClick={onSelect ? () => onSelect(slot) : undefined}
          onKeyDown={
            onSelect
              ? (event) => {
                  if (event.key !== ' ' && event.key !== 'Enter') return;
                  event.preventDefault();
                  onSelect(slot);
                }
              : undefined
          }
        >
          {onSelect && <title>{`Edit ${label}`}</title>}
          <path
            className="mouse-key-shape"
            d={outline}
            data-slot={slot}
            data-held={Boolean(held & (1 << slot))}
            data-lit={Boolean((held | pulsed) & (1 << slot))}
            data-selected={selectedSlot === slot}
          />
          {onSelect && <path className="mouse-key-hit" d={outline} strokeWidth={slot >= 3 ? 22 : 5} />}
        </g>
      ))}
    </svg>
  );
});

export interface Props {
  held: number;
  pulsed: number;
  selectedSlot: number | null;
  connected: boolean;
  wheelDirection: 'up' | 'down' | null;
  onSelect?: (slot: number) => void;
}

export const MouseArtwork = memo(function MouseArtwork({
  held,
  pulsed,
  selectedSlot,
  connected,
  wheelDirection,
  onSelect,
}: Props) {
  const id = useId();

  return (
    <>
      <MouseArtworkBase id={id} connected={connected} />
      <MouseArtworkOverlay
        id={id}
        held={held}
        pulsed={pulsed}
        selectedSlot={selectedSlot}
        wheelDirection={wheelDirection}
        onSelect={onSelect}
      />
    </>
  );
});
